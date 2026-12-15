import {AccountGate,AccountNav} from '../AccountSession';
export default function TemplatesLayout({children}:{children:React.ReactNode}){return <AccountGate><AccountNav/>{children}</AccountGate>;}
