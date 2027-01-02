/**
 * The parts of the workspace, each its own download. What every page needs stays in the first file.
 * Each part has a file here that nothing imports directly: a file that is also imported directly would be part of the first download.
 */
import { lazyPage, preloadLater } from '../lib/lazyPage';
import { hasSession } from '../lib/sharedComputer';
import { isConnectAddress, resolveWorkspaceSectionFromHash, type WorkspaceSection } from '../lib/workspaceNav';

const sections = () => import('./sections');

export const SignedOut = lazyPage(() => import('./signedOut').then((m) => m.AuthScreen));
export const MfaGateScreen = lazyPage(() => import('./secondStep').then((m) => m.MfaGateScreen));
/** "Confirm that it is you", over an open page. */
export const ConfirmDialog = lazyPage(() => import('./secondStep').then((m) => m.ConfirmDialog), true);
export const ConductScreen = lazyPage(() => import('./conduct').then((m) => m.ConductScreen));
/** An app asks a member for access, at an address of its own. */
export const ConnectPage = lazyPage(() => import('./connect').then((m) => m.ConnectPage));
export const ProfileModal = lazyPage(() => import('./profile').then((m) => m.ProfileModal), true);
/** Chat keys, calls and meetings on every page. */
export const LiveCenter = lazyPage(() => import('./live').then((m) => m.LiveCenter), true);

export const HomePage = lazyPage(() => sections().then((m) => m.HomeSection));
/** Part of Home, so that it does not push the page down a moment later. */
export const WaitingForPosition = lazyPage(() => sections().then((m) => m.WaitingForPosition), true);
export const WorkPage = lazyPage(() => sections().then((m) => m.WorkSection));
export const NotificationsPage = lazyPage(() => sections().then((m) => m.NotificationsSection));
export const SupportPage = lazyPage(() => sections().then((m) => m.SupportSection));
export const AgentPage = lazyPage(() => sections().then((m) => m.AgentSection));
export const ChatPage = lazyPage(() => import('./chat').then((m) => m.ChatSection));
export const MeetingsPage = lazyPage(() => import('./meetings').then((m) => m.MeetingsSection));
export const DepartmentPage = lazyPage(() => import('./department').then((m) => m.DepartmentSection));
export const PeoplePage = lazyPage(() => import('./people').then((m) => m.PeopleSection));
export const TrainingPage = lazyPage(() => import('./training').then((m) => m.TrainingPage));
export const ReviewPage = lazyPage(() => import('./review').then((m) => m.ReviewSection));
export const DeveloperPage = lazyPage(() => import('./developer').then((m) => m.DeveloperPage));
export const FeedbackPage = lazyPage(() => import('./feedback').then((m) => m.FeedbackSection));
export const AccountPage = lazyPage(() => import('./account').then((m) => m.AccountPage));

const PAGE: Partial<Record<WorkspaceSection, { preload: () => Promise<unknown> }>> = {
  home: { preload: () => Promise.all([HomePage.preload(), WaitingForPosition.preload()]) },
  work: WorkPage,
  notifications: NotificationsPage,
  support: SupportPage,
  agent: AgentPage,
  chat: ChatPage,
  meetings: MeetingsPage,
  department: DepartmentPage,
  people: PeoplePage,
  training: TrainingPage,
  review: ReviewPage,
  developer: DeveloperPage,
  feedback: FeedbackPage,
  account: AccountPage,
};
/** The order in which the others are fetched once the first page is open: most used first. */
export const LATER = [LiveCenter, HomePage, ChatPage, DepartmentPage, MeetingsPage, TrainingPage, PeoplePage, AccountPage, ProfileModal, ConfirmDialog, FeedbackPage];

const openedPage = () => (isConnectAddress() ? ConnectPage : (PAGE[resolveWorkspaceSectionFromHash(window.location.hash)] ?? PAGE.home!));
/** Started with the first file, while the account is still being checked, so both are there together. */
export const firstPart: Promise<unknown> = (hasSession() ? openedPage() : SignedOut).preload().then(
  () => void (hasSession() || preloadLater([HomePage, MfaGateScreen, LiveCenter])),
  () => undefined // the part tries again where it is shown
);
