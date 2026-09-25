import { createContext } from "react-router";
import type { auth } from "./auth.server";

export type SessionUser = typeof auth.$Infer.Session.user;

/**
 * The signed-in user, set by `requireUserMiddleware` on the app layout. Every
 * loader and action under that layout reads it instead of looking the session
 * up again. No default: reading it outside the layout throws rather than
 * handing back a missing user.
 */
export const userContext = createContext<SessionUser>();
