import { useEffect, useState } from 'react';
import { getLastSyncedAt, offlineDb } from '../lib/offlineDb';
import { syncPendingSubmissions } from '../lib/syncManager';

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingCount, setPendingCount] = useState(0);
  const [lastSyncedAt, setLastSyncedAtState] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  const refreshQueueMetrics = async () => {
    try {
      const [count, last] = await Promise.all([
        offlineDb.pendingSubmissions.count(),
        getLastSyncedAt(),
      ]);
      setPendingCount(count);
      setLastSyncedAtState(last);
    } catch {
      // ignore IndexedDB init race
    }
  };

  const triggerSync = async () => {
    if (!navigator.onLine) return { syncedCount: 0, failedCount: 0, remainingCount: pendingCount };
    setIsSyncing(true);
    try {
      const result = await syncPendingSubmissions();
      await refreshQueueMetrics();
      return result;
    } finally {
      setIsSyncing(false);
    }
  };

  useEffect(() => {
    void refreshQueueMetrics();

    const handleOnline = () => {
      setIsOnline(true);
      void triggerSync();
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    const handleQueueUpdated = () => {
      void refreshQueueMetrics();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('sevamis:queue-updated', handleQueueUpdated);

    const interval = window.setInterval(() => {
      void refreshQueueMetrics();
    }, 8000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('sevamis:queue-updated', handleQueueUpdated);
      window.clearInterval(interval);
    };
  }, []);

  return {
    isOnline,
    pendingCount,
    lastSyncedAt,
    isSyncing,
    triggerSync,
    refreshQueueMetrics,
  };
}
