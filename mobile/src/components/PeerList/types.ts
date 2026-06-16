import type { AppPeerDevice } from '@/features/platform/type-adapter';

export interface PeerListProps {
  peers: AppPeerDevice[];
  onRemovePeer?: (peerId: string) => void;
  onSelectPeer?: (peer: AppPeerDevice) => void;
  selectedPeerId?: string;
  theme: {
    primary: string;
    textPrimary: string;
    textSecondary: string;
    textMuted: string;
    backgroundDefault: string;
    border: string;
  };
}

export interface PeerItemProps {
  peer: AppPeerDevice;
  isSelected?: boolean;
  onSelect?: (peer: AppPeerDevice) => void;
  onRemove?: (peerId: string) => void;
  theme: {
    primary: string;
    textPrimary: string;
    textSecondary: string;
    textMuted: string;
    backgroundDefault: string;
    border: string;
  };
}
