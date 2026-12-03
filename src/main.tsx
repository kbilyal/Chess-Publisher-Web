import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import './pwa/registerPwa';
import './arbiter/installIsolatedPairingsPrint';
import './arbiter/installArbiterResultFilters';
import { ArbiterPortal } from './arbiter/ArbiterPortal';
import { installMobilePhoneMode } from './companion/mobilePhoneMode';
import './index.css';
import './companion.css';
import './companion-cloud.css';
import './companion-publish-v2.css';
import './companion-registration.css';
import './companion-roster-number.css';
import './companion-setup.css';
import './companion-conflict.css';
import './mobile-native.css';
import './companion-desktop.css';
import './companion-desktop-parity-theme.css';
import './companion-ui-polish.css';
import './arbiter/arbiter.css';
import './arbiter/organizer-pairings.css';
import './arbiter/organizer-pairings-print.css';
import './arbiter/arbiter-ui-fixes.css';
import './arbiter/arbiter-print-filter-fixes.css';
import './arbiter/arbiter-desktop-dense.css';
import './mobile-ergonomics.css';
import './companion-mobile-phone.css';

installMobilePhoneMode();

// Clear legacy Companion-only credentials without touching tournament drafts or guest sessions.
try {
  localStorage.removeItem('cpstudio.organizerToken.remembered');
  sessionStorage.removeItem('cpstudio.organizerToken.session');
} catch { /* Storage may be disabled. Guest portal remains usable. */ }
if (window.opener) window.opener = null;

// Every Companion entry uses the tournament-scoped results portal.
// Never mount the organizer workspace or request an organizer token here.
const root = createRoot(document.getElementById('root')!);
root.render(<StrictMode><ArbiterPortal /></StrictMode>);
