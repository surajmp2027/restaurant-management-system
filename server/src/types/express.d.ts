export interface AuthContext {
  id: string;
  name: string;
  role: string;
  restaurantId: string;
}

export interface PlatformAdminContext {
  id: string;
  name: string;
  email: string;
  preferredLanguage: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
      platformAdmin?: PlatformAdminContext;
    }
  }
}
