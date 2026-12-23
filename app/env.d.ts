// `wrangler types` knows only the required secrets. Google sign-in shows once both of these exist.
interface __BaseEnv_Env {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}
