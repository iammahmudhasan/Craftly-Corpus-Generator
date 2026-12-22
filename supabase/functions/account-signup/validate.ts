export interface SignupInput { email: string; password: string; fullName: string }

/** The same limits as Supabase Auth and the form (MIN_PASSWORD_LENGTH). Returns a message when refused. */
export function readSignup(body: any): SignupInput | string {
  const email = String(body?.email ?? '').trim().toLowerCase();
  const password = typeof body?.password === 'string' ? body.password : '';
  const fullName = String(body?.full_name ?? '').replace(/\s+/g, ' ').trim();
  if (email.length > 254 || !/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;.]{2,}$/.test(email)) return 'Please enter a valid email address.';
  // Names no mail server can have; an account on one could never get a message.
  if (/\.(internal|local|localhost|invalid|test|example)$/.test(email)) return 'Please enter your real email address, for example yourname@gmail.com.';
  if (!fullName || fullName.length > 120) return 'Please enter your full name.';
  if (password.length < 12) return 'Password must be at least 12 characters.';
  if (new TextEncoder().encode(password).length > 72) return 'Password is too long. Use at most 72 characters.';
  return { email, password, fullName };
}
