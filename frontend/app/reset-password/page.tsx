import { Header } from '../../components/common/Header';
import { Footer } from '../../components/common/Footer';
import { ResetPasswordForm } from '../../components/auth/PasswordResetForm';
import { c } from '../../components/site/ui';
import { imagePath } from '../../components/site/data';
export const metadata = { title: 'SUNNY — 새 비밀번호' };
export default function Page() { return <><Header /><main id="main" className={c('login-page')}><div className={c('login-photo')}><img src={imagePath('shadows.jpg')} alt="나란히 걷는 그림자 · AI 콘셉트"/><div className={c('login-photo-copy')}><p className={c('eyebrow')}>WELCOME BACK TO YOUR SUNNY</p><h2>빛은 다시<br />찾아옵니다.</h2></div></div><div className={c('login-form')}><p className={c('eyebrow')}>NEW PASSWORD</p><h1>새 비밀번호를 정해 주세요.</h1><p className={c('small-copy')}>변경하면 다른 기기의 로그인은 모두 해제되고, 새 비밀번호로 다시 로그인합니다.</p><ResetPasswordForm /></div></main><Footer /></>; }
