// Editor/TypeScript shim for Supabase Edge Functions (Deno runtime)
// Allows IDE type-checking against local @supabase/supabase-js types without altering Deno imports.

declare module 'npm:@supabase/supabase-js@2.121.0' {
  export * from '@supabase/supabase-js';
}

declare namespace Deno {
  export const env: {
    get(key: string): string | undefined;
  };

  export function serve(
    handler: (req: Request) => Response | Promise<Response>
  ): void;
}

declare module 'npm:web-push@3.6.7' {
  const webpush: {
    generateRequestDetails(
      subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
      payload: string,
      options: {
        vapidDetails: { subject: string; publicKey: string; privateKey: string };
        TTL?: number;
        urgency?: string;
        contentEncoding?: string;
      }
    ): { endpoint: string; method: string; headers: Record<string, string | number>; body: Uint8Array };
  };
  export default webpush;
}

declare module 'npm:@simplewebauthn/server@14.2.1' {
  export * from '@simplewebauthn/server';
}

declare module 'npm:@modelcontextprotocol/server@2.6.0' {
  export * from '@modelcontextprotocol/server';
}

declare module 'npm:zod@4.6.7' {
  export * from 'zod';
}
