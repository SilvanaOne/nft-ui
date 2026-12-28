"use client";

interface NavigatorWithMemory extends Navigator {
  deviceMemory?: number;
}

interface WindowWithOpera extends Window {
  opera?: string;
}

export function getSystemInfo(): {
  memoryAvailable: number;
  cpuType: string;
  numberOfCores: number;
  browser: string;
  sharedArrayBufferAvailable: boolean;
  isMobile: boolean;
  isAndroid: boolean;
  isIOS: boolean;
} {
  const nav = navigator as NavigatorWithMemory;
  const memoryAvailable = nav.deviceMemory ?? 0;
  const cpuType = navigator.hardwareConcurrency ? "Multi-core" : "Single-core";
  const numberOfCores = navigator.hardwareConcurrency || 1;
  const browser = navigator.userAgent;
  const sharedArrayBufferAvailable = typeof SharedArrayBuffer !== "undefined";
  const userAgent =
    navigator.userAgent ||
    navigator.vendor ||
    (window as WindowWithOpera).opera ||
    "";

  const isMobile = /Mobi|Android/i.test(userAgent);
  const isAndroid = /Android/i.test(userAgent);
  const isIOS = /iPhone|iPad|iPod/i.test(userAgent);

  return {
    memoryAvailable,
    cpuType,
    numberOfCores,
    browser,
    sharedArrayBufferAvailable,
    isMobile,
    isAndroid,
    isIOS,
  };
}
