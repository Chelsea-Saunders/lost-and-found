
const ensureAuth = (req, res, next) => {
    if (req.isAuthenticated && req.isAuthenticated()) {
        return next();
    }

    return res.status(401).json({ 
        message: 'Not logged in' 
    });
};

const ensureAdmin = (req, res, next) => {
    if (!req.isAuthenticated || !req.isAuthenticated()) {
        return res.status(401).json({ 
            message: 'Not logged in'
        });
    }
    if (req.user && req.user.role === 'admin') {
        return next();
    }
    return res.status(403).json({ 
        message: 'Forbidden: Admins only' 
    });
};

module.exports = {
    ensureAuth, 
    ensureAdmin
};