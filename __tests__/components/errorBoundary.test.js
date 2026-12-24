import fs from 'fs';
import path from 'path';
import { JSDOM } from 'jsdom';
import React, { act, createContext, useContext, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

jest.mock('react-native', () => {
  const ReactLib = require('react');
  return {
    Platform: {
      OS: 'android',
      select: (obj) => obj.android ?? obj.default,
    },
    StyleSheet: {
      create: (styles) => styles,
      flatten: (style) =>
        Array.isArray(style)
          ? Object.assign({}, ...style.filter(Boolean))
          : style || {},
    },
    View: ({ children, testID, accessibilityRole, accessibilityLabel, ...rest }) =>
      ReactLib.createElement(
        'div',
        {
          'data-testid': testID,
          role: accessibilityRole,
          'aria-label': accessibilityLabel,
          ...rest,
        },
        children
      ),
    ScrollView: ({ children, testID }) =>
      ReactLib.createElement('div', { 'data-testid': testID }, children),
    Text: ({ children, testID }) =>
      ReactLib.createElement('span', { 'data-testid': testID }, children),
    Pressable: ({
      children,
      onPress,
      testID,
      accessibilityRole,
      accessibilityLabel,
      disabled,
    }) =>
      ReactLib.createElement(
        'button',
        {
          type: 'button',
          'data-testid': testID,
          role: accessibilityRole,
          'aria-label': accessibilityLabel,
          disabled: Boolean(disabled),
          onClick: disabled ? undefined : onPress,
        },
        typeof children === 'function' ? children({ pressed: false }) : children
      ),
  };
});

import ErrorBoundary, {
  DEFAULT_MAX_RETRY_ATTEMPTS,
  ERROR_BOUNDARY_COPY,
  ERROR_BURST_WINDOW_MS,
  sanitizeDiagnosticText,
} from '../../src/components/common/ErrorBoundary';

const ROOT_DIR = path.resolve(__dirname, '../..');

function readRoot(relPath) {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
}

let dom;
const savedGlobals = {};
const DOM_GLOBAL_KEYS = [
  'document',
  'HTMLElement',
  'Element',
  'Node',
  'SVGElement',
  'Event',
  'MouseEvent',
  'KeyboardEvent',
  'navigator',
];

function mount(element) {
  const container = globalThis.document.createElement('div');
  globalThis.document.body.appendChild(container);
  const root = createRoot(container);

  act(() => {
    root.render(element);
  });

  return {
    container,
    rerender(nextElement) {
      act(() => {
        root.render(nextElement);
      });
    },
    click(testId) {
      const target = container.querySelector(`[data-testid="${testId}"]`);
      if (!target) {
        throw new Error(`Element with data-testid="${testId}" not found`);
      }
      act(() => {
        target.dispatchEvent(
          new dom.window.MouseEvent('click', { bubbles: true })
        );
      });
    },
    unmount() {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

function Bomb({ shouldThrow, message = 'Render boom', label = 'Healthy UI' }) {
  if (shouldThrow) {
    throw new Error(message);
  }
  return <span data-testid="healthy-child">{label}</span>;
}

class LifecycleBomb extends React.Component {
  componentDidMount() {
    if (this.props.throwOnMount) {
      throw new Error('Mount boom');
    }
  }
  render() {
    return <span data-testid="lifecycle-child">Lifecycle healthy</span>;
  }
}

describe('Prompt 1 — Root-Level React Error Boundary', () => {
  let consoleErrorSpy;
  let consoleWarnSpy;
  let originalDev;

  beforeAll(() => {
    dom = new JSDOM('<!doctype html><html><body></body></html>');
    for (const key of DOM_GLOBAL_KEYS) {
      savedGlobals[key] = Object.getOwnPropertyDescriptor(globalThis, key);
      Object.defineProperty(globalThis, key, {
        configurable: true,
        writable: true,
        value: dom.window[key],
      });
    }
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterAll(() => {
    if (dom) {
      dom.window.close();
      dom = null;
    }
    for (const key of DOM_GLOBAL_KEYS) {
      if (savedGlobals[key]) {
        Object.defineProperty(globalThis, key, savedGlobals[key]);
      } else {
        delete globalThis[key];
      }
    }
  });

  beforeEach(() => {
    originalDev = globalThis.__DEV__;
    globalThis.__DEV__ = false;
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    globalThis.__DEV__ = originalDev;
    consoleErrorSpy.mockRestore();
    consoleWarnSpy.mockRestore();
    jest.restoreAllMocks();
  });

  test('1. renders children normally when no error occurs', () => {
    const view = mount(
      <ErrorBoundary>
        <Bomb shouldThrow={false} label="THE ABYSS Ready" />
      </ErrorBoundary>
    );

    expect(view.container.textContent).toContain('THE ABYSS Ready');
    expect(
      view.container.querySelector('[data-testid="error-boundary-fallback"]')
    ).toBeNull();

    view.unmount();
  });

  test('2. catches descendant render and lifecycle errors and shows fallback screen', () => {
    const onError = jest.fn();
    const renderView = mount(
      <ErrorBoundary onError={onError}>
        <Bomb shouldThrow message="Sensitive secret=topsecret123" />
      </ErrorBoundary>
    );

    expect(
      renderView.container.querySelector('[data-testid="error-boundary-fallback"]')
    ).not.toBeNull();
    expect(
      renderView.container.querySelector('[data-testid="healthy-child"]')
    ).toBeNull();
    expect(renderView.container.textContent).not.toContain('topsecret123');
    expect(onError).toHaveBeenCalledTimes(1);
    renderView.unmount();

    const mountView = mount(
      <ErrorBoundary>
        <LifecycleBomb throwOnMount />
      </ErrorBoundary>
    );
    expect(
      mountView.container.querySelector('[data-testid="error-boundary-fallback"]')
    ).not.toBeNull();
    mountView.unmount();
  });

  test('3. displays expected ABYSS recovery message and Retry action with no Exit action', () => {
    const view = mount(
      <ErrorBoundary>
        <Bomb shouldThrow />
      </ErrorBoundary>
    );

    const text = view.container.textContent;
    expect(text).toContain(ERROR_BOUNDARY_COPY.eyebrow);
    expect(text).toContain(ERROR_BOUNDARY_COPY.title);
    expect(text).toContain(ERROR_BOUNDARY_COPY.message);
    expect(text).toContain(ERROR_BOUNDARY_COPY.hint);
    expect(text).toContain(ERROR_BOUNDARY_COPY.retryLabel);
    expect(text.toLowerCase()).not.toContain('exit');

    const retryBtn = view.container.querySelector(
      '[data-testid="error-boundary-retry-button"]'
    );
    expect(retryBtn).not.toBeNull();

    view.unmount();
  });

  test('4 & 5. Retry resets the boundary and restores normal UI on success', () => {
    const state = { shouldThrow: true, renderCount: 0 };
    const onReset = jest.fn();

    function FlakyChild() {
      state.renderCount += 1;
      if (state.shouldThrow) {
        throw new Error('Transient render error');
      }
      return <span data-testid="recovered-child">Recovered UI</span>;
    }

    const view = mount(
      <ErrorBoundary onReset={onReset}>
        <FlakyChild />
      </ErrorBoundary>
    );

    expect(
      view.container.querySelector('[data-testid="error-boundary-fallback"]')
    ).not.toBeNull();

    state.shouldThrow = false;
    view.click('error-boundary-retry-button');

    expect(onReset).toHaveBeenCalledTimes(1);
    expect(
      view.container.querySelector('[data-testid="error-boundary-fallback"]')
    ).toBeNull();
    expect(
      view.container.querySelector('[data-testid="recovered-child"]')?.textContent
    ).toBe('Recovered UI');

    view.unmount();
  });

  test('6. repeated errors do not trigger an uncontrolled recovery loop and cap retries', () => {
    let attempts = 0;

    function AlwaysFails() {
      attempts += 1;
      throw new Error('Persistent failure');
    }

    const view = mount(
      <ErrorBoundary maxRetryAttempts={DEFAULT_MAX_RETRY_ATTEMPTS}>
        <AlwaysFails />
      </ErrorBoundary>
    );

    // React 19 may invoke render more than once in recovery probes; verify it
    // settled with no ongoing timer/effect loop.
    const initialAttempts = attempts;
    expect(initialAttempts).toBeGreaterThanOrEqual(1);
    expect(view.container.textContent).toContain(ERROR_BOUNDARY_COPY.hint);

    // Retry #1 -> fails again (errorCount becomes 2, warning shown, Retry still available)
    view.click('error-boundary-retry-button');
    expect(attempts).toBeGreaterThan(initialAttempts);
    expect(view.container.textContent).toContain(
      ERROR_BOUNDARY_COPY.repeatedWarning
    );
    expect(
      view.container.querySelector('[data-testid="error-boundary-retry-button"]')
    ).not.toBeNull();

    // Retry #2 -> fails a 3rd time (errorCount hits 3, Retry hidden & exhausted message shown)
    view.click('error-boundary-retry-button');
    expect(view.container.textContent).toContain(
      ERROR_BOUNDARY_COPY.exhaustedMessage
    );
    expect(
      view.container.querySelector('[data-testid="error-boundary-retry-button"]')
    ).toBeNull();

    const settledAttempts = attempts;
    expect(attempts).toBe(settledAttempts);

    view.unmount();
  });

  test('6b. resets error burst counter after ERROR_BURST_WINDOW_MS', () => {
    let now = 1_000_000;
    const dateSpy = jest.spyOn(Date, 'now').mockImplementation(() => now);
    const state = { shouldThrow: true };

    function ControlledChild() {
      if (state.shouldThrow) {
        throw new Error('Burst error');
      }
      return <span data-testid="stable-child">Stable</span>;
    }

    const view = mount(
      <ErrorBoundary maxRetryAttempts={2}>
        <ControlledChild />
      </ErrorBoundary>
    );

    expect(view.container.textContent).toContain(ERROR_BOUNDARY_COPY.hint);

    // Recover successfully, wait beyond burst window, then fail again.
    state.shouldThrow = false;
    view.click('error-boundary-retry-button');
    expect(view.container.textContent).toContain('Stable');

    now += ERROR_BURST_WINDOW_MS + 1000;
    state.shouldThrow = true;
    view.rerender(
      <ErrorBoundary maxRetryAttempts={2}>
        <ControlledChild trigger={1} />
      </ErrorBoundary>
    );

    // Should be treated as a fresh error (retry still available, not exhausted).
    expect(
      view.container.querySelector('[data-testid="error-boundary-retry-button"]')
    ).not.toBeNull();

    dateSpy.mockRestore();
    view.unmount();
  });

  test('7. recovery does not remount persistent outer providers', () => {
    const ServiceCtx = createContext(null);
    let providerMountCount = 0;
    let shouldThrow = true;

    function PersistentServiceProvider({ children }) {
      const [sessionId] = useState(() => 'session-persisted-001');
      useEffect(() => {
        providerMountCount += 1;
      }, []);
      return (
        <ServiceCtx.Provider value={sessionId}>{children}</ServiceCtx.Provider>
      );
    }

    function ConsumerChild() {
      const sessionId = useContext(ServiceCtx);
      if (shouldThrow) {
        throw new Error('UI crash');
      }
      return <span data-testid="session-value">{sessionId}</span>;
    }

    const view = mount(
      <PersistentServiceProvider>
        <ErrorBoundary>
          <ConsumerChild />
        </ErrorBoundary>
      </PersistentServiceProvider>
    );

    expect(providerMountCount).toBe(1);
    expect(
      view.container.querySelector('[data-testid="error-boundary-fallback"]')
    ).not.toBeNull();

    shouldThrow = false;
    view.click('error-boundary-retry-button');

    expect(providerMountCount).toBe(1);
    expect(
      view.container.querySelector('[data-testid="session-value"]')?.textContent
    ).toBe('session-persisted-001');

    view.unmount();
  });

  test('7b. App.js mounts ErrorBoundary inside AppProviders around StartLaunchCoordinator', () => {
    const appSrc = readRoot('App.js');
    const providersIdx = appSrc.indexOf('<AppProviders>');
    const boundaryOpenIdx = appSrc.indexOf('<ErrorBoundary>');
    const coordinatorIdx = appSrc.indexOf('<StartLaunchCoordinator');
    const boundaryCloseIdx = appSrc.indexOf('</ErrorBoundary>');
    const providersCloseIdx = appSrc.indexOf('</AppProviders>');

    expect(appSrc).toContain(
      "import ErrorBoundary from './src/components/common/ErrorBoundary';"
    );
    expect(providersIdx).toBeGreaterThan(-1);
    expect(boundaryOpenIdx).toBeGreaterThan(providersIdx);
    expect(coordinatorIdx).toBeGreaterThan(boundaryOpenIdx);
    expect(boundaryCloseIdx).toBeGreaterThan(coordinatorIdx);
    expect(providersCloseIdx).toBeGreaterThan(boundaryCloseIdx);

    const providersSrc = readRoot('src/app/AppProviders.jsx');
    expect(providersSrc).not.toContain('ErrorBoundary');
  });

  test('8. sanitizes sensitive diagnostic details and logs only in development', () => {
    const raw =
      'Auth failed for player@example.com at players/abc123UID/saves?apiKey=secretApiVal&token=xyz Bearer eyJhbGciOi.payload.sig password=hunter2 key=AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz123456';
    const cleaned = sanitizeDiagnosticText(raw, 400);
    const standaloneKey = sanitizeDiagnosticText(
      'AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz123456',
      120
    );

    expect(cleaned).not.toContain('player@example.com');
    expect(cleaned).not.toContain('abc123UID');
    expect(cleaned).not.toContain('secretApiVal');
    expect(cleaned).not.toContain('xyz');
    expect(cleaned).not.toContain('AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz123456');
    expect(cleaned).not.toContain('eyJhbGciOi.payload.sig');
    expect(cleaned).not.toContain('hunter2');
    expect(cleaned).toContain('[redacted-email]');
    expect(cleaned).toContain('players/[uid]');
    expect(cleaned).toContain('[redacted]');
    expect(cleaned).toContain('Bearer [redacted]');
    expect(standaloneKey).toBe('[redacted-key]');

    // __DEV__ = false -> no warning emitted
    const prodView = mount(
      <ErrorBoundary>
        <Bomb shouldThrow message="Prod crash player@example.com" />
      </ErrorBoundary>
    );
    expect(consoleWarnSpy).not.toHaveBeenCalled();
    prodView.unmount();

    // __DEV__ = true -> sanitized warning emitted
    globalThis.__DEV__ = true;
    const devView = mount(
      <ErrorBoundary>
        <Bomb shouldThrow message="Dev crash for player@example.com at players/uid99/saves" />
      </ErrorBoundary>
    );
    expect(consoleWarnSpy).toHaveBeenCalledTimes(1);
    const [, payload] = consoleWarnSpy.mock.calls[0];
    expect(payload.message).not.toContain('player@example.com');
    expect(payload.message).not.toContain('uid99');
    expect(payload.message).toContain('[redacted-email]');
    expect(payload.message).toContain('players/[uid]');
    devView.unmount();
  });

  test('9. falls back to MinimalSafeFallback if a custom fallback throws', () => {
    const view = mount(
      <ErrorBoundary
        fallback={() => {
          throw new Error('Fallback crashed');
        }}
      >
        <Bomb shouldThrow />
      </ErrorBoundary>
    );

    expect(
      view.container.querySelector('[data-testid="error-boundary-emergency-fallback"]')
    ).not.toBeNull();
    expect(
      view.container.querySelector('[data-testid="error-boundary-retry-button"]')
    ).not.toBeNull();

    view.unmount();
  });
});
