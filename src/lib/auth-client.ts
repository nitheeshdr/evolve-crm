import { createAuthClient } from 'better-auth/react';
import { organizationClient } from 'better-auth/client/plugins';

// Same-origin: no URL needed in the browser bundle.
export const authClient = createAuthClient({ plugins: [organizationClient()] });
