import type { PeerDevice, TransferFile } from '@/types/transfer';

export interface SecurityPolicy {
  requirePairing: boolean;
  verifyChecksum: boolean;
  allowUnknownPeers: boolean;
}

export const defaultSecurityPolicy: SecurityPolicy = {
  requirePairing: true,
  verifyChecksum: true,
  allowUnknownPeers: false,
};

export class SecurityService {
  constructor(private readonly policy: SecurityPolicy = defaultSecurityPolicy) {}

  canConnect(peer: PeerDevice) {
    return this.policy.allowUnknownPeers || peer.id.length > 0;
  }

  shouldVerifyFiles(files: TransferFile[]) {
    return this.policy.verifyChecksum && files.length > 0;
  }

  getPolicy() {
    return this.policy;
  }
}
