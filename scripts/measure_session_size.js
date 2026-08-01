/**
 * Measure the worst-case serialized Supabase session, to decide whether the
 * auth session can live in a single SecureStore value.
 *
 * SecureStore's documented practical limit is 2048 bytes per value on Android
 * (values are stored in SharedPreferences encrypted via the Keystore).
 *
 * The worst case is NOT the anonymous session we ship today -- it is the
 * PGS-LINKED session, which is exactly what durable storage is a prerequisite
 * for. It carries two identities and PGS profile metadata inline, twice over:
 * once in the JWT claims and again in the user object.
 */

const now = Math.floor(Date.now() / 1000);
const HOUR = 60 * 60;
const iso = new Date().toISOString();

const appMeta = {
  provider: 'google_play_games',
  providers: ['anonymous', 'google_play_games'],
};

const userMeta = {
  player_id: 'g' + '9'.repeat(20),
  display_name: 'AndrewTheMarbleKing',
  avatar_url: 'https://lh3.googleusercontent.com/a/' + 'A'.repeat(64),
  title: 'Legend',
};

const claims = {
  aud: 'authenticated',
  exp: now + HOUR,
  iat: now,
  iss: 'https://frtedkwjcdmlsukxstrv.supabase.co/auth/v1',
  sub: '11111111-2222-3333-4444-555555555555',
  role: 'authenticated',
  aal: 'aal1',
  session_id: '66666666-7777-8888-9999-000000000000',
  is_anonymous: false,
  app_metadata: appMeta,
  user_metadata: userMeta,
  amr: [
    { method: 'anonymous', timestamp: now - HOUR },
    { method: 'oauth', timestamp: now },
  ],
};

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(claims)}.${'s'.repeat(43)}`;

const identity = (provider) => ({
  identity_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  id: userMeta.player_id,
  user_id: claims.sub,
  identity_data: { sub: userMeta.player_id, ...userMeta },
  provider,
  last_sign_in_at: iso,
  created_at: iso,
  updated_at: iso,
});

const session = {
  access_token: jwt,
  refresh_token: 'abcdef'.repeat(10),
  expires_in: HOUR,
  expires_at: now + HOUR,
  token_type: 'bearer',
  user: {
    id: claims.sub,
    aud: 'authenticated',
    role: 'authenticated',
    email: '',
    phone: '',
    is_anonymous: false,
    app_metadata: appMeta,
    user_metadata: userMeta,
    identities: [identity('anonymous'), identity('google_play_games')],
    created_at: iso,
    updated_at: iso,
    last_sign_in_at: iso,
  },
};

const serialized = JSON.stringify(session);
const bytes = Buffer.byteLength(serialized);
const LIMIT = 2048;

console.log('access_token (JWT) bytes :', jwt.length);
console.log('full session JSON bytes  :', bytes);
console.log('SecureStore value limit  :', LIMIT);
console.log('EXCEEDS LIMIT            :', bytes > LIMIT);
console.log('chunks needed at 1800B   :', Math.ceil(bytes / 1800));
