import jwt from 'jsonwebtoken';
import type { Server as SocketServer } from 'socket.io';
import { prisma } from '../lib/prisma.js';
import { ACCESS_COOKIE, parseCookies } from '../lib/cookies.js';
import { isValidObjectId } from '../lib/serializers.js';

export const restaurantRoom = (restaurantId: string) => `restaurant:${restaurantId}`;
export const tableRoom = (tableId: string) => `table:${tableId}`;
export const publicMenuRoom = (restaurantId: string) => `menu:${restaurantId}`;
export const publicSiteRoom = (restaurantId: string) => `site:${restaurantId}`;

export function configureSocketIO(io: SocketServer) {
  io.use(async (socket, next) => {
    try {
      const authToken = socket.handshake.auth?.token as string | undefined;
      const cookieToken = parseCookies(socket.handshake.headers.cookie)[ACCESS_COOKIE];
      const token = authToken || cookieToken;
      if (!process.env.JWT_SECRET) return next(new Error('Unauthorized'));

      if (token) {
        const claims = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] }) as {
          sub: string;
          restaurantId: string;
          scope: string;
          ver: number;
        };
        if (claims.scope !== 'hotel' || !isValidObjectId(claims.sub) || !isValidObjectId(claims.restaurantId)) {
          return next(new Error('Unauthorized'));
        }
        const staff = await prisma.staff.findFirst({
          where: { id: claims.sub, restaurantId: claims.restaurantId, active: true },
          select: { id: true, restaurantId: true, role: true, tokenVersion: true },
        });
        if (!staff || staff.tokenVersion !== claims.ver) return next(new Error('Unauthorized'));
        socket.data.restaurantId = staff.restaurantId;
        socket.data.staffSocket = true;
      } else if (socket.handshake.auth?.tableCode) {
        const table = await prisma.table.findUnique({
          where: { publicCode: String(socket.handshake.auth.tableCode) },
          select: { id: true, restaurantId: true },
        });
        if (!table) return next(new Error('Invalid table QR code'));
        socket.data.restaurantId = table.restaurantId;
        socket.data.tableId = table.id;
      } else if (socket.handshake.auth?.siteSlug) {
        const restaurant = await prisma.restaurant.findUnique({
          where: { slug: String(socket.handshake.auth.siteSlug).toLowerCase().trim() },
          select: { id: true, slug: true },
        });
        if (!restaurant) return next(new Error('Restaurant not found'));
        socket.data.restaurantId = restaurant.id;
        socket.data.siteSlug = restaurant.slug;
      } else {
        return next(new Error('Unauthorized'));
      }
      return next();
    } catch {
      return next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    if (socket.data.staffSocket) socket.join(restaurantRoom(socket.data.restaurantId));
    else if (socket.data.tableId) {
      socket.join(tableRoom(socket.data.tableId));
      socket.join(publicMenuRoom(socket.data.restaurantId));
    } else if (socket.data.siteSlug) {
      socket.join(publicSiteRoom(socket.data.restaurantId));
    }
  });
}
