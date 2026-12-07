import { digest } from './release.mjs';

// Transport contract: status and commit must authenticate the same owner,
// controller and epoch. The production implementation must enforce these on
// every official writer. This coordinator is not a production Cloud adapter.
export class Divergence extends Error {}

function assertHead(head, tournament, epoch) {
  if (!head || head.tournament !== tournament || head.epoch !== epoch ||
      !Number.isSafeInteger(head.revision) || head.revision < 0 ||
      !/^[a-f0-9]{64}$/.test(head.hash || '')) throw new Divergence('Invalid or stale authority response');
}
function proveHead(local, pending, remote) {
  if (remote.revision < local.ack_revision || remote.revision > local.head_revision)
    throw new Divergence('Remote revision outside protected journal');
  const expected = remote.revision === local.ack_revision ? local.ack_hash :
    pending.find(op => op.revision === remote.revision)?.hash;
  if (expected !== remote.hash) throw new Divergence('Remote history differs; preserve both copies');
}

// Exactly one in-flight recovery per tournament, including while local edits
// continue. The journal must be durable; acknowledgement is never inferred
// from an HTTP status or an unverified response.
export function createRecovery(journal, transport) {
  const running = new Map();
  async function drain(tournament, epoch) {
    for (;;) {
      const remote = await transport.status(tournament, epoch);
      const local = journal.status(tournament);
      if (!local || local.epoch !== epoch) throw new Divergence('Local authority unavailable');
      const pending = journal.pending(tournament, epoch);
      assertHead(remote,tournament,epoch);
      proveHead(local,pending,remote);
      journal.acknowledge(tournament,epoch,remote.revision,remote.hash);
      const next = journal.pending(tournament,epoch)[0];
      if (!next) return { revision:remote.revision, hash:remote.hash };
      const receipt = await transport.commit({
        tournament,epoch,id:next.id,revision:next.revision,
        previousHash:next.previous_hash,payload:next.payload
      });
      assertHead(receipt,tournament,epoch);
      if (receipt.operationId !== next.id || receipt.revision !== next.revision ||
          receipt.hash !== next.hash) throw new Divergence('Unverified operation receipt');
      journal.acknowledge(tournament,epoch,receipt.revision,receipt.hash);
    }
  }
  return (tournament,epoch) => {
    const active = running.get(tournament);
    if (active) {
      if (active.epoch !== epoch) return Promise.reject(new Divergence('Concurrent authority change'));
      return active.promise;
    }
    const promise = drain(tournament,epoch).finally(()=>running.delete(tournament));
    running.set(tournament,{epoch,promise});
    return promise;
  };
}

export function operationHash({tournament,epoch,id,revision,previousHash,payload}) {
  return digest(JSON.stringify([tournament,epoch,revision,previousHash,id,payload]));
}
