import { ViewerLoading } from '@/components/viewer/WatchClient';
import { WatchModal } from '@/components/viewer/WatchModal';

/** Shown the instant a watch link is clicked, while the game loads on the server. */
export default function Loading(): React.ReactElement {
    return (
        <WatchModal title={null} fullHref={null}>
            <ViewerLoading />
        </WatchModal>
    );
}
