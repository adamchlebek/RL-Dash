import type { Metadata } from 'next';
import { SettingsPanel } from './SettingsPanel';

export const metadata: Metadata = { title: 'Settings' };

export default function SettingsPage(): React.ReactElement {
    return <SettingsPanel />;
}
