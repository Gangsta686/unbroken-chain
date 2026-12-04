// Turns an ApiError / PaymentError code into a translated message.

const SECTIONS = ['errors', 'bet.errors', 'topup.errors'];

export function messageFor(t, error) {
  const code = error?.code;
  if (code === 'network') return t('common.network');
  for (const section of SECTIONS) {
    const key = `${section}.${code}`;
    const text = t(key);
    if (text !== key) return text;
  }
  return t('common.errorGeneric');
}
