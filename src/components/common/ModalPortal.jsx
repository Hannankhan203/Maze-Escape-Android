import React, {
  createContext,
  useContext,
  useState,
  useSyncExternalStore,
} from 'react';
import { StyleSheet, View } from 'react-native';
import { LAYOUT } from '../../theme/tokens';

const ModalPortalContext = createContext(null);

const EMPTY_SNAPSHOT = Object.freeze([]);

function createModalPortalStore() {
  const entries = new Map();
  const listeners = new Set();
  let snapshot = EMPTY_SNAPSHOT;

  const emit = () => {
    snapshot = Array.from(entries.entries());
    listeners.forEach((listener) => listener());
  };

  return {
    upsert(id, node) {
      const prev = entries.get(id);
      if (prev === node) {
        return;
      }
      entries.set(id, node);
      emit();
    },
    remove(id) {
      if (!entries.has(id)) {
        return;
      }
      entries.delete(id);
      emit();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot() {
      return snapshot;
    },
  };
}

/**
 * Provides an external-store-backed portal channel so in-tree modals render at
 * the application root without creating a separate Android Dialog window or
 * re-rendering ancestor screens on keystrokes.
 */
export function ModalPortalProvider({ children }) {
  const [store] = useState(createModalPortalStore);

  return (
    <ModalPortalContext.Provider value={store}>
      {children}
    </ModalPortalContext.Provider>
  );
}

/**
 * Renders active modal overlays inside the main Activity view hierarchy above
 * application screens and below StartTransitionOverlay.
 */
export function ModalPortalHost() {
  const store = useContext(ModalPortalContext);
  const entries = useSyncExternalStore(
    store ? store.subscribe : noopSubscribe,
    store ? store.getSnapshot : getEmptySnapshot,
    store ? store.getSnapshot : getEmptySnapshot
  );

  if (!store || entries.length === 0) {
    return null;
  }

  return (
    <View
      collapsable={false}
      pointerEvents="box-none"
      style={styles.host}
      testID="modal-portal-host"
    >
      {entries.map(([id, node]) => (
        <React.Fragment key={id}>{node}</React.Fragment>
      ))}
    </View>
  );
}

export function useModalPortalStore() {
  return useContext(ModalPortalContext);
}

function noopSubscribe() {
  return () => {};
}

function getEmptySnapshot() {
  return EMPTY_SNAPSHOT;
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: LAYOUT.zIndex.modal,
    elevation: LAYOUT.zIndex.modal,
  },
});
