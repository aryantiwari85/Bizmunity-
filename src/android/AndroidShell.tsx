import React from 'react';
import { Capacitor } from '@capacitor/core';
import { LazyMotion, MotionConfig, domMax } from 'motion/react';
import { AndroidStatusBar } from './AndroidStatusBar';
import { Toaster } from './ds/Toast';
import { DialogHost } from './ds/DialogHost';

// In the installed Android app the phone's real status bar is shown above the app,
// so the simulated one (clock / signal / battery) is only drawn on the web.
const IS_NATIVE_APP = Capacitor.isNativePlatform();

interface AndroidShellProps {
  children: React.ReactNode;
  lightTheme?: boolean;
}

// Make :active (press feedback) fire immediately on touch in every WebView.
if (typeof document !== 'undefined') document.addEventListener('touchstart', () => undefined, { passive: true });

export const AndroidShell: React.FC<AndroidShellProps> = ({ children, lightTheme = false }) => {
  return (
    <LazyMotion features={domMax} strict>
      {/* reducedMotion="user": with the OS "reduce motion" setting on, movement is dropped and only fades remain */}
      <MotionConfig reducedMotion="user">
        <div className="h-screen w-screen bg-surface-2 flex items-center justify-center sm:p-2 select-none overflow-hidden">
          {/* Mobile Device Frame Container (desktop browsers only) */}
          <div className="w-full sm:max-w-[412px] h-full sm:h-[96vh] sm:max-h-[860px] bg-white sm:rounded-[44px] sm:shadow-float sm:border-[6px] sm:border-navy flex flex-col overflow-hidden relative">
            {/* Simulated status bar (web only) */}
            {!IS_NATIVE_APP && <AndroidStatusBar lightTheme={lightTheme} />}
            {/* Screen viewport */}
            <div className="flex-1 flex flex-col overflow-hidden relative" style={{ paddingTop: IS_NATIVE_APP ? 'var(--sat)' : undefined }}>
              {children}
              {/* v3.4.0: pickers/sheets opened from inside form fields render here (app-level layer) */}
              <div id="bz-overlay-root" />
              <DialogHost />
              <Toaster />
            </div>
          </div>
        </div>
      </MotionConfig>
    </LazyMotion>
  );
};
