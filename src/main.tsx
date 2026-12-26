import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import BiometricLockGate from './components/BiometricLockGate.tsx';
import './index.css';
import { initNativeChrome, installNativeFetchBridge } from './utils/nativeApp.ts';

installNativeFetchBridge();
void initNativeChrome();

createRoot(document.getElementById('root')!).render(
  <BiometricLockGate>
    <App />
  </BiometricLockGate>
);
