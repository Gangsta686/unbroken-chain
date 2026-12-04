import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { fetchInvoices } from '../../lib/api';

/** Read-only list of the user's own invoices (my_invoices view). */
export function useInvoices(onError) {
  const [invoices, setInvoices] = useState([]);
  const [isLoading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setInvoices((await fetchInvoices(supabase, 20)) ?? []);
    } catch (error) {
      onError?.(error);
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    reload();
  }, [reload]);

  return { invoices, isLoading, reload };
}
