import AppKit
import Foundation
import Security

private let port = 18789
private let origin = "http://127.0.0.1:\(port)"
private let resource = Bundle.main.resourceURL!.resolvingSymlinksInPath()
private let launchID = UUID().uuidString
private let accountToken = UUID().uuidString
private let logURL = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Logs/ChessPublisher Offline Shield TEST/server.log")
private let process = Process()

private func accountCacheKey() throws -> Data {
    let query: [String:Any] = [kSecClass as String:kSecClassGenericPassword,
        kSecAttrService as String:"org.chess-publisher.offline-shield.qa",
        kSecAttrAccount as String:"read-only-cache-key"]
    var read = query
    read[kSecReturnData as String] = true
    read[kSecMatchLimit as String] = kSecMatchLimitOne
    var item: CFTypeRef?
    let status = SecItemCopyMatching(read as CFDictionary,&item)
    if status == errSecSuccess, let key = item as? Data, key.count == 32 { return key }
    guard status == errSecItemNotFound else { throw NSError(domain:NSOSStatusErrorDomain,code:Int(status == errSecSuccess ? errSecDecode : status)) }
    var key = Data(count:32)
    let randomStatus = key.withUnsafeMutableBytes { ptr in SecRandomCopyBytes(kSecRandomDefault,32,ptr.baseAddress!) }
    guard randomStatus == errSecSuccess else { throw NSError(domain:NSOSStatusErrorDomain,code:Int(randomStatus)) }
    var add = query
    add[kSecValueData as String] = key
    let result = SecItemAdd(add as CFDictionary,nil)
    if result == errSecDuplicateItem { return try accountCacheKey() }
    guard result == errSecSuccess else { throw NSError(domain:NSOSStatusErrorDomain,code:Int(result)) }
    return key
}

private func startServer() throws {
    let digest = try String(contentsOf: resource.appendingPathComponent("manifest.sha256"), encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines)
    let logs = logURL.deletingLastPathComponent()
    try FileManager.default.createDirectory(at: logs, withIntermediateDirectories: true)
    let log = logURL
    if !FileManager.default.fileExists(atPath: log.path) { FileManager.default.createFile(atPath: log.path, contents: nil) }
    let handle = try FileHandle(forWritingTo: log)
    try handle.seekToEnd()
    process.executableURL = resource.appendingPathComponent("node")
    process.arguments = [resource.appendingPathComponent("shield/server.mjs").path,
                         resource.appendingPathComponent("app").path, digest, String(port), "--qa"]
    var env = ProcessInfo.processInfo.environment
    env["CP_SHIELD_LAUNCH_ID"] = launchID
    if !CommandLine.arguments.contains("--self-test") {
        env["CP_SHIELD_ACCOUNT_TOKEN"] = accountToken
        env["CP_SHIELD_ACCOUNT_KEY"] = try accountCacheKey().base64EncodedString()
        env["CP_SHIELD_ACCOUNT_DIR"] = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/ChessPublisher Offline Shield TEST/Account").path
        env["CP_SHIELD_FIDE_DIR"] = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/ChessPublisher Offline Shield TEST/FIDE").path
    }
    env["CP_SHIELD_PARENT_PID"] = String(ProcessInfo.processInfo.processIdentifier)
    process.environment = env
    process.standardOutput = handle
    process.standardError = handle
    try process.run()
}

private func stopServer() {
    if process.isRunning { process.terminate(); process.waitUntilExit() }
}

private func serverHealthy() -> Bool {
    guard process.isRunning else { return false }
    let curl = Process()
    let pipe = Pipe()
    curl.executableURL = URL(fileURLWithPath: "/usr/bin/curl")
    curl.arguments = ["--silent","--fail","--noproxy","*","--max-time","1",origin+"/shield/health"]
    curl.standardOutput = pipe
    curl.standardError = FileHandle.nullDevice
    do { try curl.run() } catch { return false }
    let data = pipe.fileHandleForReading.readDataToEndOfFile()
    curl.waitUntilExit()
    guard curl.terminationStatus == 0, process.isRunning,
          let info = try? JSONSerialization.jsonObject(with: data) as? [String:Any],
          let manifest = try? Data(contentsOf: resource.appendingPathComponent("app/shield-manifest.json")),
          let release = try? JSONSerialization.jsonObject(with: manifest) as? [String:Any] else { return false }
    return info["mode"] as? String == "isolated-qa" && info["release"] as? String == release["release"] as? String && info["launchId"] as? String == launchID && info["pid"] as? Int32 == process.processIdentifier
}

final class Delegate: NSObject, NSApplicationDelegate {
    private var item: NSStatusItem!
    private var state: NSMenuItem!
    private var openItem: NSMenuItem!
    private var timer: Timer?
    private var attempts = 0

    func applicationDidFinishLaunching(_ notification: Notification) {
        item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        item.button?.title = "♜ Shield TEST"
        let menu = NSMenu()
        state = NSMenuItem(title:"Starting isolated local server…",action:nil,keyEquivalent:"")
        menu.addItem(state)
        openItem = NSMenuItem(title:"Open test workspace",action:#selector(openWorkspace),keyEquivalent:"o")
        openItem.target = self
        openItem.isEnabled = false
        menu.autoenablesItems = false
        menu.addItem(openItem)
        let connect = NSMenuItem(title:"Connect Google / current tournament (TEST)",action:#selector(openAccount),keyEquivalent:"")
        connect.target = self
        menu.addItem(connect)
        let browserBridge = NSMenuItem(title:"Show Chrome / Edge test bridge folder",action:#selector(showBrowserBridge),keyEquivalent:"")
        browserBridge.target = self
        menu.addItem(browserBridge)
        menu.addItem(.separator())
        let quit = NSMenuItem(title:"Quit Offline Shield TEST",action:#selector(quitApp),keyEquivalent:"q")
        quit.target = self
        menu.addItem(quit)
        item.menu = menu
        do {
            try startServer()
            timer = Timer.scheduledTimer(withTimeInterval: 0.5,repeats:true) { [weak self] _ in
                guard let self = self else { return }
                self.attempts += 1
                if serverHealthy() {
                    self.timer?.invalidate()
                    self.state.title = "Local test server ready • no Cloud access"
                    self.openItem.isEnabled = true
                    self.openWorkspace()
                    process.terminationHandler = { [weak self] _ in
                        DispatchQueue.main.async {
                            self?.state.title = "Local server stopped"
                            self?.openItem.isEnabled = false
                        }
                    }
                } else if !process.isRunning || self.attempts > 40 {
                    self.timer?.invalidate()
                    stopServer()
                    self.showError("Could not start the test server. Check whether port 18789 is already in use and see the server log in Library/Logs.")
                }
            }
        } catch { showError(error.localizedDescription) }
    }
    @objc private func openWorkspace() {
        NSWorkspace.shared.open(URL(string:origin+"/app/workspace.html")!)
    }
    @objc private func openAccount() {
        guard serverHealthy() else { return }
        NSWorkspace.shared.open(URL(string:origin+"/shield/connect#"+accountToken)!)
    }
    @objc private func showBrowserBridge() {
        NSWorkspace.shared.open(resource.appendingPathComponent("ChromeBridge",isDirectory:true))
    }
    @objc private func quitApp() { NSApplication.shared.terminate(nil) }
    private func showError(_ message:String) {
        state.title = "Local server unavailable"
        let alert = NSAlert()
        alert.messageText = "Offline Shield TEST"
        alert.informativeText = message
        alert.runModal()
        NSApplication.shared.terminate(nil)
    }
    func applicationWillTerminate(_ notification:Notification) { stopServer() }
}

@main struct Shield {
    static func main() {
        if CommandLine.arguments.contains("--self-test") {
            do {
                try startServer()
                defer { stopServer() }
                for _ in 0..<40 {
                    if serverHealthy() { print("Native launcher and bundled server PASS"); return }
                    if !process.isRunning { break }
                    Thread.sleep(forTimeInterval:0.25)
                }
                fputs("Bundled server health failed\n",stderr)
                if let log = try? String(contentsOf:logURL,encoding:.utf8) { fputs(String(log.suffix(6000)),stderr) }
                stopServer()
                exit(1)
            } catch {
                fputs("Launcher failed: \(error)\n",stderr)
                exit(1)
            }
        }
        let app = NSApplication.shared
        let delegate = Delegate()
        app.delegate = delegate
        app.setActivationPolicy(.accessory)
        app.run()
        withExtendedLifetime(delegate) {}
    }
}
