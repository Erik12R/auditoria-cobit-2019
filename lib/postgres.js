'use strict';

function esSupabase(cadena) {
  try {
    const { hostname } = new URL(cadena);
    return hostname.endsWith('.supabase.co') || hostname.endsWith('.pooler.supabase.com');
  } catch (_) {
    return false;
  }
}

module.exports = { esSupabase };
