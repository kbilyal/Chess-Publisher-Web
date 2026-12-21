from __future__ import annotations

from pathlib import Path
import subprocess
import sys
import tempfile

from engine_runtime import (
    EngineRuntimeError,
    GACRUX_VERSION,
    _run_common_main,
    assert_pairing_trf_history_width,
    normalize_pairing_trf_method,
    read_pairing_text,
    run_pairing,
    sync_pairing_trf_scores,
)

ROOT = Path(__file__).resolve().parents[3]
GACRUX = ROOT / "engine" / "gacrux" / "pairingchecker.py"

FIXTURE_R1 = """012 Chess-Publisher v1.05.00 Stable - Normal Swiss
022 London
032 ENG
042 2026/09/01
052 2026/09/05
062 8
072 8
092 Individual Swiss
102 IA David Sedgwick
122 90+30
142 5
152 W
162  W 1.0    D 0.5    L 0.0    Z 0.0    P 1.0
182 Chess-Publisher v1.05.00 Stable
001    1 m GM Carlsen, Magnus                   2832 NOR 1503014     1990/11/30  0.0    1
001    2 m GM Caruana, Fabiano                  2805 USA 24116068    1992/07/30  0.0    2
001    3 m GM Nakamura, Hikaru                  2802 USA 2020009     1987/12/09  0.0    3
001    4 m GM Anand, Viswanathan                2751 IND 5000017     1969/12/11  0.0    4
001    5 m GM Topalov, Veselin                  2727 BUL 2900084     1975/03/15  0.0    5
001    6 m GM Georgiev, Kiril                   2658 BUL 2900025     1965/11/28  0.0    6
001    7 m GM Stefanova, Antoaneta              2568 BUL 2900220     1979/04/19  0.0    7
001    8 m GM Cheparinov, Ivan                  2542 BUL 2905540     1986/11/26  0.0    8
"""


def build_beta34_player_line(*, start_no: int, name: str, rating: int, fed: str, fide_id: str, birth: str, rank: int, rounds: list[tuple[int, str, str]]) -> str:
    """Mirror beta.34 buildTRFPlayerLine exact one-based field positions."""
    line = [" "] * max(101, 91 + len(rounds) * 10)

    def set_field(start: int, length: int, value: object, right: bool = False) -> None:
        text = str(value if value is not None else "")[:length]
        text = text.rjust(length) if right else text.ljust(length)
        for offset, char in enumerate(text):
            line[start - 1 + offset] = char

    score = 0.0
    for _, _, result in rounds:
        if result in ("1", "+", "F", "U", "W"):
            score += 1.0
        elif result in ("=", "H", "D"):
            score += 0.5

    set_field(1, 3, "001")
    set_field(5, 4, start_no, True)
    set_field(10, 1, "m")
    set_field(11, 3, "GM")
    set_field(15, 33, name)
    set_field(49, 4, rating, True)
    set_field(54, 3, fed.upper()[:3])
    set_field(58, 11, fide_id, True)
    set_field(70, 10, birth)
    set_field(81, 4, f"{score:.1f}", True)
    set_field(86, 4, rank, True)
    for index, (opponent, colour, result) in enumerate(rounds):
        start = 92 + index * 10
        set_field(start, 4, opponent if opponent > 0 else "0000", True if opponent > 0 else False)
        set_field(start + 5, 1, colour if colour in ("w", "b") else "-")
        set_field(start + 7, 1, result[:1])
    return "".join(line)


def build_beta34_multi_round_fixture() -> str:
    players = [
        (1, "Carlsen, Magnus", 2832, "NOR", "1503014", "1990/11/30", [(5, "w", "1"), (2, "b", "1"), (3, "w", "1")]),
        (2, "Caruana, Fabiano", 2805, "USA", "24116068", "1992/07/30", [(6, "b", "1"), (1, "w", "0"), (7, "b", "1")]),
        (3, "Nakamura, Hikaru", 2802, "USA", "2020009", "1987/12/09", [(7, "w", "1"), (4, "b", "1"), (1, "b", "0")]),
        (4, "Anand, Viswanathan", 2751, "IND", "5000017", "1969/12/11", [(8, "b", "1"), (3, "w", "0"), (5, "b", "=")]),
        (5, "Topalov, Veselin", 2727, "BUL", "2900084", "1975/03/15", [(1, "b", "0"), (8, "w", "1"), (4, "w", "=")]),
        (6, "Georgiev, Kiril", 2658, "BUL", "2900025", "1965/11/28", [(2, "w", "0"), (7, "b", "0"), (8, "w", "1")]),
        (7, "Stefanova, Antoaneta", 2568, "BUL", "2900220", "1979/04/19", [(3, "b", "0"), (6, "w", "1"), (2, "w", "0")]),
        (8, "Cheparinov, Ivan", 2542, "BUL", "2905540", "1986/11/26", [(4, "w", "0"), (5, "b", "0"), (6, "b", "0")]),
    ]
    lines = ["012 Chess-Publisher beta.34 exact-column multi-round fixture", "142 7", "152 W", "192 FIDE_DUTCH_2025"]
    for rank, (start_no, name, rating, fed, fide_id, birth, rounds) in enumerate(players, start=1):
        lines.append(build_beta34_player_line(start_no=start_no, name=name, rating=rating, fed=fed, fide_id=fide_id, birth=birth, rank=rank, rounds=rounds))
    return "\r\n".join(lines) + "\r\n"


FIXTURE_R4 = build_beta34_multi_round_fixture()


def direct_gacrux(trf: str, round_no: int, announced_rounds: int) -> list[tuple[int, int]]:
    synced, _ = sync_pairing_trf_scores(trf)
    with tempfile.TemporaryDirectory(prefix="cp-direct-gacrux-") as temp_name:
        temp = Path(temp_name)
        inp = temp / "input.trf"
        out = temp / "output.txt"
        inp.write_bytes(synced.encode("latin-1", errors="replace"))
        command = [
            sys.executable, str(GACRUX), "-p", "-m", "dutch",
            "-i", str(inp), "-o", str(out), "-f", "TRF", "-F", "TXT", "-d", "T",
            "-n", str(round_no), "-N", str(announced_rounds), "-t", "W", "-x", "weighted",
        ]
        result = subprocess.run(command, cwd=GACRUX.parent, text=True, capture_output=True, timeout=20)
        if result.returncode != 0:
            raise AssertionError(f"direct Gacrux failed: {result.stderr}\n{result.stdout}")
        raw = out.read_text(encoding="latin-1", errors="replace")
        if raw.lstrip().startswith("### Error"):
            raise AssertionError(f"direct Gacrux rejected the fixture: {raw}\n{result.stderr}\n{result.stdout}")
        return read_pairing_text(raw, "direct Gacrux")


def assert_worker_matches_desktop(trf: str, round_no: int, announced_rounds: int) -> None:
    expected = direct_gacrux(trf, round_no, announced_rounds)
    worker = run_pairing(trf, round_no, announced_rounds, "W", [])
    actual = read_pairing_text(worker["output"], "Worker Gacrux")
    assert actual == expected, f"Worker/Desktop mismatch: {actual} != {expected}"
    assert worker["engine"] == "Gacrux 1.12.66"
    assert worker["checker"]["state"] == "pass"
    assert worker["independentChecker"]["state"] == "unavailable"


def assert_worker_dutch_method_lock() -> None:
    """Reproduce the upstream Error 510 condition and prove Worker lock repairs it.

    FIDE_DUBOV is understood by the TRF parser but is not implemented by the
    pairingchecker. Without the Web Worker post-argparse Dutch lock, this exact
    input reaches upstream Error 510. The wrapper must enforce the same Dutch
    method that desktop passes via `-m dutch`.
    """
    stale = FIXTURE_R1.replace(
        "182 Chess-Publisher v1.05.00 Stable\n",
        "182 Chess-Publisher v1.05.00 Stable\n192 FIDE_DUBOV\n",
    )
    synced, _ = sync_pairing_trf_scores(stale)
    with tempfile.TemporaryDirectory(prefix="cp-worker-method-lock-") as temp_name:
        temp = Path(temp_name)
        inp = temp / "input.trf"
        out = temp / "output.txt"
        inp.write_bytes(synced.encode("latin-1", errors="replace"))
        argv = [
            "pairingchecker.py", "-p",
            "-i", str(inp), "-o", str(out), "-f", "TRF", "-F", "TXT", "-d", "T",
            "-n", "1", "-N", "5", "-t", "W", "-x", "weighted",
        ]
        code, stdout, stderr = _run_common_main("pairingchecker", argv, out)
        raw = out.read_text(encoding="latin-1", errors="replace")
        actual = read_pairing_text(raw, "Worker method-lock Gacrux")
        expected = direct_gacrux(FIXTURE_R1, 1, 5)
        assert code == 0, f"method lock returned exit={code}: {stderr}\n{stdout}\n{raw}"
        assert actual == expected, f"method lock pairing mismatch: {actual} != {expected}"


def assert_pairing_method_canonicalization() -> None:
    normalized, changed = normalize_pairing_trf_method(FIXTURE_R1)
    assert changed is True
    assert normalized.count("192 FIDE_DUTCH_2025") == 1
    assert normalized.index("192 FIDE_DUTCH_2025") < normalized.index("001    1")

    normalized_again, changed_again = normalize_pairing_trf_method(normalized)
    assert changed_again is False
    assert normalized_again == normalized

    stale = FIXTURE_R1.replace(
        "182 Chess-Publisher v1.05.00 Stable\n",
        "182 Chess-Publisher v1.05.00 Stable\n192 FIDE_DUBOV\n",
    )
    try:
        normalize_pairing_trf_method(stale)
    except EngineRuntimeError as exc:
        assert "supports FIDE Dutch System only" in str(exc)
    else:
        raise AssertionError("non-Dutch TRF method was not rejected by the pairing route")


def assert_gacrux_error_diagnostics() -> None:
    raw = "### Error 510\n\rMethod 'FIDE_DUBOV' not implemented\r\n"
    try:
        read_pairing_text(raw, "Gacrux 1.12.66")
    except EngineRuntimeError as exc:
        message = str(exc)
        assert "Error 510" in message
        assert "Method 'FIDE_DUBOV' not implemented" in message
    else:
        raise AssertionError("Gacrux Error 510 text was misparsed as a pairing")


def assert_pairing_phase_exception_diagnostics() -> None:
    """A real upstream Python exception must not collapse to generic Error 510."""
    import pairingchecker as pairingchecker_module

    original_do_checker = pairingchecker_module.pairingchecker.do_checker

    def explode_do_checker(self):
        raise KeyError("fixture-runtime-cause")

    explode_do_checker.__name__ = "do_checker"
    pairingchecker_module.pairingchecker.do_checker = explode_do_checker
    try:
        with tempfile.TemporaryDirectory(prefix="cp-worker-phase-diagnostics-") as temp_name:
            temp = Path(temp_name)
            inp = temp / "input.trf"
            out = temp / "output.txt"
            normalized, _ = normalize_pairing_trf_method(FIXTURE_R1)
            inp.write_bytes(normalized.encode("latin-1", errors="replace"))
            argv = [
                "pairingchecker.py", "-p", "-m", "dutch",
                "-i", str(inp), "-o", str(out), "-f", "TRF", "-F", "TXT", "-d", "T",
                "-n", "1", "-N", "5", "-t", "W", "-x", "weighted",
            ]
            try:
                _run_common_main("pairingchecker", argv, out)
            except EngineRuntimeError as exc:
                message = str(exc)
                assert "pairing computation" in message
                assert "KeyError" in message
                assert "fixture-runtime-cause" in message
                assert "Program error" not in message
            else:
                raise AssertionError("pairing phase exception was swallowed as a generic Gacrux error")
    finally:
        pairingchecker_module.pairingchecker.do_checker = original_do_checker


def assert_team_trf_generation() -> None:
    # Exercise the new upstream format without exposing team pairing on the Dutch route.
    with tempfile.TemporaryDirectory() as temp:
        subprocess.run([
            sys.executable, "-m", "gacrux.tournamentgenerator", "-g", "1", "-n", "3",
            "-p", "6", "-m", "fideteam-typeb", "-T", "4", "6", "-S", "0", "0", "0",
            "-o", str(Path(temp) / "team%d.trf"),
        ], cwd=GACRUX.parents[1], check=True, timeout=30)
        trf = (Path(temp) / "team0000.trf").read_text()
        lines = trf.splitlines()
        assert "082 6" in lines and "192 FIDE_TEAM_TYPEB_MP_GP" in lines
        assert sum(line.startswith("001 ") for line in lines) == 36
        assert sum(line.startswith("310 ") for line in lines) == 6
        try:
            normalize_pairing_trf_method(trf)
        except EngineRuntimeError as exc:
            assert "supports FIDE Dutch System only" in str(exc)
        else:
            raise AssertionError("Team TRF accepted by the individual Dutch route")


def main() -> None:
    assert GACRUX_VERSION == "1.12.66"
    assert GACRUX.exists(), GACRUX
    version_text = (GACRUX.parent / "version.py").read_text(encoding="utf-8")
    assert '__version__ = "1.12.66"' in version_text
    reported = subprocess.check_output([sys.executable, str(GACRUX), "-V"], text=True).strip()
    assert reported == f"pairingchecker ver. {GACRUX_VERSION}", reported

    assert_team_trf_generation()
    print("PASS: Gacrux team TRF generation and individual Dutch boundary")
    assert_pairing_trf_history_width(FIXTURE_R4, 4)
    synced, repairs = sync_pairing_trf_scores(FIXTURE_R4)
    assert synced.endswith("\r\n")
    assert repairs == 0, f"beta.34 exact-column fixture unexpectedly needed {repairs} score repair(s)"
    synced_again, second_repairs = sync_pairing_trf_scores(synced)
    assert synced_again == synced
    assert second_repairs == 0
    print("PASS: beta.34 exact-column multi-round TRF is score-stable")

    assert_pairing_method_canonicalization()
    print("PASS: Web pairing TRF method is canonical FIDE Dutch and non-Dutch input is rejected")
    assert_worker_dutch_method_lock()
    print("PASS: in-process Worker reasserts desktop -m dutch semantics and blocks upstream Error 510 drift")
    assert_gacrux_error_diagnostics()
    print("PASS: Gacrux Error 510 diagnostics preserve the upstream reason")
    assert_pairing_phase_exception_diagnostics()
    print("PASS: real Gacrux pairing-phase Python exceptions preserve type and cause")

    assert_worker_matches_desktop(FIXTURE_R1, 1, 5)
    print("PASS: Web Worker wrapper matches desktop Gacrux on Round 1 fixture")
    assert_worker_matches_desktop(FIXTURE_R4, 4, 7)
    print("PASS: Web Worker wrapper matches desktop Gacrux on beta.34 exact-column multi-round fixture")
    print("Web engine runtime parity: PASS")


if __name__ == "__main__":
    main()