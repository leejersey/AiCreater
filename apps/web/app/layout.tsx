import type {Metadata} from 'next';
import '@fontsource/noto-serif-sc/600.css';
import '@fontsource/noto-serif-sc/700.css';
import '@fontsource/noto-sans-sc/400.css';
import '@fontsource/noto-sans-sc/500.css';
import '@fontsource/noto-sans-sc/600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/600.css';
// 全局样式按区域拆分，按顺序引入（后面的文件可以覆盖前面的）。
import './styles/00-base.css';
import './styles/01-workspace.css';
import './styles/02-courses.css';
import './styles/03-account.css';
import './styles/04-home.css';
import './styles/05-modals.css';
import './styles/06-layout.css';
import './styles/07-responsive.css';
import './styles/08-toast-skeleton.css';
import './styles/09-workbench-cards.css';
import './styles/10-manuscript-modes.css';
import './styles/11-research.css';
import './styles/12-agent-video.css';
import './styles/13-manuscript-tools.css';
import './styles/14-storyboard.css';
import './styles/15-refinement.css';
import './styles/16-review.css';
import './styles/17-studio.css';
import './styles/18-manuscript.css';
import './styles/19-steps.css';
import './styles/20-account.css';
import './styles/21-hotwall.css';
import './styles/22-layouts.css';
import {AccountSession} from './AccountSession';
import {ConfirmProvider} from './ConfirmContext';
import {ToastProvider} from './ToastContext';
export const metadata: Metadata = {title: 'AI Creater · 教学视频工作台', description: '通用知识、编程与AI教学视频编辑器'};
export default function Layout({children}: {children: React.ReactNode}) {
  return <html lang="zh-CN"><body><AccountSession><ToastProvider><ConfirmProvider>{children}</ConfirmProvider></ToastProvider></AccountSession></body></html>;
}
