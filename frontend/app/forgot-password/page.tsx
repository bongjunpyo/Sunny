import { Header } from '../../components/common/Header';
import { Footer } from '../../components/common/Footer';
import { RequestPasswordResetForm } from '../../components/auth/PasswordResetForm';
import { c } from '../../components/site/ui';
import { imagePath } from '../../components/site/data';
export const metadata = { title: 'SUNNY — 비밀번호 재설정' };
export default function Page() { return <><Header /><main id="main" className={c('login-page')}><div className={c('login-photo')}><img src={imagePath('shadows.jpg')} alt="나란히 걷는 그림자 · AI 콘셉트"/><div className={c('login-photo-copy')}><p className={c('eyebrow')}>WELCOME BACK TO YOUR SUNNY</p><h2>빛은 다시<br />찾아옵니다.</h2></div></div><div className={c('login-form')}><p className={c('eyebrow')}>RESET YOUR PASSWORD</p><h1>비밀번호를 잊으셨나요?</h1><p className={c('small-copy')}>가입한 이메일을 적어 주세요. 이메일로 가입한 계정이면 재설정 링크를 보내 드립니다.</p><RequestPasswordResetForm /></div></main><Footer /></>; }
