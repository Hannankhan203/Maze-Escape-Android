import { useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, useWindowDimensions } from 'react-native';

const ORIENTATION_WIDTH_THRESHOLD = 20;
const RESIZE_SETTLE_DELAY_MS = 250;

/**
 * Tracks live and keyboard-latched window dimensions across Android
 * `adjustResize` (including Expo Go) and `adjustPan` configurations.
 *
 * - `stableWidth` / `stableHeight` remain locked while the soft keyboard is
 *   visible so background images and underlying screens do not reflow/flicker.
 * - `additionalBottomInset` computes any keyboard overlap not already subtracted
 *   by the OS window resize so in-tree overlays never double-subtract height.
 */
export function useKeyboardMetrics() {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [stableSize, setStableSize] = useState(() => ({
    width: windowWidth,
    height: windowHeight,
  }));

  const keyboardVisibleRef = useRef(false);
  const settleTimerRef = useRef(null);

  useEffect(() => {
    const showEvent =
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent =
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const handleShow = (event) => {
      if (settleTimerRef.current !== null) {
        clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
      keyboardVisibleRef.current = true;
      const reportedHeight = Math.max(
        0,
        Math.round(event?.endCoordinates?.height || 0)
      );
      setKeyboardHeight(reportedHeight);
    };

    const handleHide = () => {
      keyboardVisibleRef.current = false;
      setKeyboardHeight(0);
    };

    const showSub = Keyboard.addListener(showEvent, handleShow);
    const hideSub = Keyboard.addListener(hideEvent, handleHide);

    return () => {
      if (settleTimerRef.current !== null) {
        clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    if (settleTimerRef.current !== null) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }

    if (keyboardHeight > 0 || keyboardVisibleRef.current) {
      return undefined;
    }

    setStableSize((prev) => {
      const orientationChanged =
        (windowWidth > windowHeight) !== (prev.width > prev.height) ||
        Math.abs(windowWidth - prev.width) > ORIENTATION_WIDTH_THRESHOLD;

      if (orientationChanged || windowHeight >= prev.height) {
        if (prev.width === windowWidth && prev.height === windowHeight) {
          return prev;
        }
        return { width: windowWidth, height: windowHeight };
      }
      return prev;
    });

    // Defer accepting a smaller height when no keyboard is reported so an
    // OS adjustResize event arriving right before keyboardDidShow never
    // overwrites the un-shrunk baseline.
    settleTimerRef.current = setTimeout(() => {
      settleTimerRef.current = null;
      if (keyboardVisibleRef.current) {
        return;
      }
      setStableSize((prev) => {
        if (prev.width === windowWidth && prev.height === windowHeight) {
          return prev;
        }
        return { width: windowWidth, height: windowHeight };
      });
    }, RESIZE_SETTLE_DELAY_MS);

    return () => {
      if (settleTimerRef.current !== null) {
        clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
    };
  }, [windowWidth, windowHeight, keyboardHeight]);

  const isKeyboardVisible = keyboardHeight > 0;
  const osShrunkHeight = isKeyboardVisible
    ? Math.max(0, stableSize.height - windowHeight)
    : 0;
  const additionalBottomInset = isKeyboardVisible
    ? Math.max(0, keyboardHeight - osShrunkHeight)
    : 0;

  return {
    windowWidth,
    windowHeight,
    stableWidth: stableSize.width,
    stableHeight: stableSize.height,
    keyboardHeight,
    isKeyboardVisible,
    additionalBottomInset,
  };
}

export default useKeyboardMetrics;
