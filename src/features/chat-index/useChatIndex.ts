/* Chat index reads for any extension context. The background owns IndexedDB and
 * bumps `cu.indexVersion` after every write; these hooks re-query on that bump. */

import { useEffect, useState } from 'react';
import { KEYS } from '../../shared/constants';
import { sendToBackground } from '../../shared/messaging';
import type { ChatEdit, ChatRecord } from '../../shared/types';

function useIndexVersion(): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && KEYS.indexVersion in changes) setV(Date.now());
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => {
      try {
        chrome.storage.onChanged.removeListener(onChange);
      } catch {
        /* extension reloaded */
      }
    };
  }, []);
  return v;
}

export function useChatIndex(enabled: boolean): ChatRecord[] | null {
  const version = useIndexVersion();
  const [records, setRecords] = useState<ChatRecord[] | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void sendToBackground<ChatRecord[]>({ type: 'cu/index/query' }).then((r) => alive && setRecords(r ?? []));
    return () => {
      alive = false;
    };
  }, [enabled, version]);
  return enabled ? records : null;
}

export function useChatRecord(id: string | null, enabled: boolean): ChatRecord | null {
  const version = useIndexVersion();
  const [record, setRecord] = useState<ChatRecord | null>(null);
  useEffect(() => {
    if (!enabled || !id) {
      setRecord(null);
      return;
    }
    let alive = true;
    void sendToBackground<ChatRecord | null>({ type: 'cu/index/get', id }).then((r) => alive && setRecord(r ?? null));
    return () => {
      alive = false;
    };
  }, [id, enabled, version]);
  return record;
}

export function editChatIndex(edit: ChatEdit) {
  return sendToBackground({ type: 'cu/index/edit', edit });
}
