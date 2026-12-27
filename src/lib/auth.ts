import { AuthClient } from '@supabase/auth-js';
import { SUPABASE_KEY, SUPABASE_URL } from './config';

/** E-mail sign-in. `keep` remembers it on this computer (Admin); a POS only needs it for a moment. */
export const auth = (keep = false) =>
  new AuthClient({
    url: `${SUPABASE_URL}/auth/v1`,
    headers: { apikey: SUPABASE_KEY },
    persistSession: keep,
    autoRefreshToken: keep,
    storageKey: 'hakmaan-admin',
    detectSessionInUrl: false,
  });

export const loginError = (e: { status?: number; code?: string }) =>
  e.code === 'invalid_credentials' ? 'ອີເມວ ຫຼື ລະຫັດຜ່ານບໍ່ຖືກຕ້ອງ' : e.status === 429 ? 'ລອງຫຼາຍເທື່ອເກີນໄປ ກະລຸນາລໍຖ້າແລ້ວລອງໃໝ່' : 'ເຂົ້າລະບົບບໍ່ໄດ້ ກະລຸນາລອງໃໝ່';
