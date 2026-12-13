'use client';

import React from 'react';
import { LocateFixed, Plus, Settings, Zap, PanelBottomOpen, PanelBottomClose } from 'lucide-react';

interface MobileNavBarProps {
  onCenterLocation: () => void;
  onCapturePoint: () => void;
  isPanelOpen: boolean;
  onTogglePanel: () => void;
  onOpenSettings: () => void;
  autoCaptureEnabled: boolean;
  onToggleAutoCapture: () => void;
  capturedCount: number;
  isRoverActive: boolean;
}

export default function MobileNavBar({
  onCenterLocation,
  onCapturePoint,
  isPanelOpen,
  onTogglePanel,
  onOpenSettings,
  autoCaptureEnabled,
  onToggleAutoCapture,
  capturedCount,
  isRoverActive,
}: MobileNavBarProps) {
  return (
    <nav
      aria-label="Mobile quick controls"
      className="fixed bottom-0 left-0 right-0 z-[520] bg-slate-950/95 border-t border-slate-800 px-2 py-1.5 flex items-center justify-around md:hidden shadow-2xl backdrop-blur-md font-sans"
    >
      {/* 1. Center Location */}
      <button
        onClick={onCenterLocation}
        className="flex flex-col items-center justify-center p-1 text-slate-300 hover:text-white transition active:scale-95 min-w-[52px]"
      >
        <LocateFixed className="w-5 h-5 text-cyan-400" />
        <span className="text-[10px] font-medium text-slate-300 mt-0.5">Center</span>
      </button>

      {/* 2. Toggle Survey Workspace Drawer */}
      <button
        onClick={onTogglePanel}
        className={`flex flex-col items-center justify-center p-1 transition active:scale-95 min-w-[52px] ${
          isPanelOpen ? 'text-cyan-300' : 'text-slate-300 hover:text-white'
        }`}
      >
        {isPanelOpen ? (
          <PanelBottomClose className="w-5 h-5 text-cyan-400" />
        ) : (
          <PanelBottomOpen className="w-5 h-5 text-cyan-400" />
        )}
        <span className="text-[10px] font-medium mt-0.5">
          {isPanelOpen ? 'Hide' : 'Workspace'}
        </span>
      </button>

      {/* 3. Primary Capture Button */}
      <button
        onClick={onCapturePoint}
        disabled={!isRoverActive}
        className={`flex items-center justify-center px-3.5 py-2 rounded-xl text-xs font-bold transition active:scale-95 shadow-md ${
          isRoverActive
            ? 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
            : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700/50'
        }`}
      >
        <Plus className="w-4 h-4 mr-1 stroke-[3]" />
        <span>Plot ({capturedCount})</span>
      </button>

      {/* 4. Auto Capture Toggle */}
      <button
        onClick={onToggleAutoCapture}
        className={`flex flex-col items-center justify-center p-1 transition active:scale-95 min-w-[52px] ${
          autoCaptureEnabled ? 'text-amber-400 font-bold' : 'text-slate-400 hover:text-white'
        }`}
      >
        <Zap className="w-5 h-5" />
        <span className="text-[10px] font-medium mt-0.5">
          {autoCaptureEnabled ? 'Auto ON' : 'Auto'}
        </span>
      </button>

      {/* 5. Settings */}
      <button
        onClick={onOpenSettings}
        className="flex flex-col items-center justify-center p-1 text-slate-300 hover:text-white transition active:scale-95 min-w-[52px]"
      >
        <Settings className="w-5 h-5" />
        <span className="text-[10px] font-medium text-slate-300 mt-0.5">Settings</span>
      </button>
    </nav>
  );
}
