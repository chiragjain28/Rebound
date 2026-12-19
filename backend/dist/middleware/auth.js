"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireAdmin = exports.authenticateToken = void 0;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const index_1 = require("../index");
function verifyJwtWithFallback(token, primarySecret) {
    try {
        return jsonwebtoken_1.default.verify(token, primarySecret);
    }
    catch {
        if (primarySecret !== 'rebound_secret_key_2026') {
            try {
                return jsonwebtoken_1.default.verify(token, 'rebound_secret_key_2026');
            }
            catch {
                return null;
            }
        }
        return null;
    }
}
const authenticateToken = async (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) {
        return res.status(401).json({ error: 'Access token missing' });
    }
    const secret = process.env.JWT_SECRET || 'rebound_secret_key_2026';
    const decoded = verifyJwtWithFallback(token, secret);
    if (!decoded?.username) {
        return res.status(403).json({ error: 'Invalid or expired token' });
    }
    try {
        const staff = await index_1.prisma.staff.findUnique({
            where: { username: String(decoded.username).toLowerCase() },
            select: { username: true, role: true, name: true }
        });
        if (!staff) {
            return res.status(401).json({ error: 'Staff session no longer valid. Please log in again.' });
        }
        req.user = {
            username: staff.username,
            role: staff.role,
            name: staff.name
        };
        next();
    }
    catch (err) {
        return res.status(500).json({ error: err?.message || 'Authentication check failed' });
    }
};
exports.authenticateToken = authenticateToken;
const requireAdmin = (req, res, next) => {
    const role = (req.user?.role || '').toLowerCase();
    if (role !== 'owner' && role !== 'admin') {
        return res.status(403).json({ error: 'Admin access required' });
    }
    next();
};
exports.requireAdmin = requireAdmin;
