import 'server-only';
import { betterAuth } from 'better-auth';
import { nextCookies } from 'better-auth/next-js';
import { organization } from 'better-auth/plugins';
import { haveIBeenPwned } from 'better-auth/plugins/haveibeenpwned';
import { env } from '@/env';
import { authDb } from './db';
import { ensureTenant } from './tenancy';

function build() {
  const e = env();
  const github = e.GITHUB_CLIENT_ID && e.GITHUB_CLIENT_SECRET
    ? { github: { clientId: e.GITHUB_CLIENT_ID, clientSecret: e.GITHUB_CLIENT_SECRET } }
    : undefined;

  return betterAuth({
    appName: 'Evolve CRM',
    baseURL: e.APP_URL,
    secret: e.BETTER_AUTH_SECRET,
    database: authDb(),
    trustedOrigins: [e.APP_URL],
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      autoSignIn: true,
    },
    socialProviders: github,
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24,      // refresh daily
    },
    rateLimit: {
      enabled: true,
      window: e.AUTH_RATE_LIMIT_WINDOW_S,
      max: e.AUTH_RATE_LIMIT_MAX,
      customRules: {
        '/sign-in/email': { window: 60, max: e.AUTH_SIGNIN_MAX_PER_MIN },
        '/sign-up/email': { window: 60, max: e.AUTH_SIGNUP_MAX_PER_MIN },
      },
    },
    advanced: {
      useSecureCookies: e.APP_URL.startsWith('https://'),
      // Trust only X-Forwarded-For, which the Caddy proxy overwrites with the real peer IP.
      // The web container is not reachable except through the proxy.
      ipAddress: { ipAddressHeaders: ['x-forwarded-for'] },
    },
    plugins: [
      haveIBeenPwned(), // reject passwords found in known breaches
      organization({
        organizationLimit: e.MAX_ORGS_PER_USER,
        invitationExpiresIn: e.INVITE_EXPIRES_HOURS * 3600,
        // No email provider in the demo: admins share the invite link. The invitee must sign in
        // with the invited email address. Production: configure email + verification.
        organizationHooks: {
          // Every organisation gets its own isolated tenant (schema + DB role).
          afterCreateOrganization: async ({ organization: org }) => {
            await ensureTenant(org.id, org.name);
          },
        },
      }),
      nextCookies(), // must be last
    ],
  });
}

let instance: ReturnType<typeof build> | undefined;

export function getAuth() {
  instance ??= build();
  return instance;
}

export type Session = NonNullable<Awaited<ReturnType<ReturnType<typeof getAuth>['api']['getSession']>>>;
