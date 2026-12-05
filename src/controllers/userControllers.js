const mongoose = require('mongoose');
const User = require('../models/User');
const Post = require('../models/Post');
const Item = require('../models/Item');
const Claim = require('../models/Claim');
const Message = require('../models/Message');
const userTransactions = require('../db/userTransactions');

// fields safe to return from user endpoints
const publicFields = 'name email role createdAt';

const getMyProfile = async (req, res) => {
    try {
        const user = await User.findById(req.user._id)
            .select(publicFields)
            .lean();

        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        return res.status(200).json(user);
    } catch (err) {
        console.error(err);
        return res.status(500).json({ message: 'Server error' });
    }
};

const updateMyProfile = async (req, res) => {
    try {
        const user = await User.findByIdAndUpdate(
            req.user._id,
            { $set: req.profileUpdates },
            { new: true, runValidators: true },
        ).select(publicFields).lean();

        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        return res.status(200).json(user);
    } catch (err) {
        if (err.code === 11000) {
            return res.status(409).json({ message: 'Email address is already in use' });
        }
        if (err.name === 'ValidationError') {
            return res.status(400).json({ message: 'Invalid profile data' });
        }
        console.error(err);
        return res.status(500).json({ message: 'Server error' });
    }
};

const deleteMyAccount = async (req, res) => {
    let sessionEnded = false;
    try {
        const result = await userTransactions.withUserTransaction(req.user._id, async session => {
            const user = await User.findById(req.user._id, null, { session })
                .select(publicFields).lean();
            if (!user) return { status: 404, body: { message: 'User not found' } };

            if (user.role === 'admin' && await User.countDocuments({ role: 'admin' }, { session }) <= 1) {
                return { status: 409, body: { message: 'Cannot delete the last administrator' } };
            }

            const references = [
                [Post, { user: user._id }],
                [Item, { userId: user._id }],
                [Claim, { $or: [{ userId: user._id }, { reviewedBy: user._id }] }],
                [Message, { senderId: user._id }],
            ];
            // MongoDB does not support parallel operations on a transaction session.
            for (const [Model, filter] of references) {
                if (await Model.exists(filter, { session })) {
                    return { status: 409, body: { message: 'Cannot delete account while related records exist' } };
                }
            }

            // Session cleanup is performed once even if MongoDB retries the callback.
            // Cleanup failures abort the transaction and leave the account intact.
            if (!sessionEnded) {
                await new Promise((resolve, reject) => req.logout(err => err ? reject(err) : resolve()));
                if (req.session) {
                    await new Promise((resolve, reject) => req.session.destroy(err => err ? reject(err) : resolve()));
                }
                sessionEnded = true;
            }
            const deleted = await User.findByIdAndDelete(user._id, { session });
            if (!deleted) throw Object.assign(new Error('User not found'), { status: 404 });
            return { status: 200, body: { message: 'Account deleted' } };
        }, { lockAdministrators: true, missingStatus: 404 });

        if (sessionEnded) res.clearCookie('connect.sid');
        return res.status(result.status).json(result.body);
    } catch (err) {
        console.error(err);
        return res.status(err.status || 500).json({ message: err.status ? err.message : 'Server error' });
    }
};

// get all users
const getAllUsers = async(req, res) => {
    try {
        if(req.user.role !== 'admin') {
            return res.status(403).json({
                message: 'Admin access required'
            });
        }

        const user = await User.find() 
            .select(publicFields)
            .sort({ createdAt: -1 })
            .lean();

        res.status(200).json(user);

    } catch (err) {

        console.error(err);
        res.status(500).json({ 
            message: 'Server error'
         });
    }
};

// get user by id
const getUserById = async(req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({
                message: 'Invalid user ID'
            });
        }

        const isSelf = 
            String(req.user._id) === req.params.id;
            
        const isAdmin = req.user.role === 'admin';

        if (!isSelf && !isAdmin) {
            return res.status(403).json({
                message: 'Forbidden'
            });
        }

        const user = await User.findById(req.params.id)
            .select(publicFields)
            .lean();

        if (!user) {
            return res.status(404).json({
                message: 'User not found'
            });
        }

        res.status(200).json(user);

    } catch (err) {

        console.error(err);
        if (err.name === 'CastError') {
            return res.status(400).json({
                message: 'Invalid user ID'
            });
        }

        res.status(500).json({ message: 'Server error' });
    }
};

// edit user role
const updateUserRole = async (req, res) => {
    try {
        if (req.user.role !== 'admin') {
            return res.status(403).json({ message: 'Admin access required' });
        }
        const { role: newRole } = req.body || {};
        if (!['user', 'admin'].includes(newRole)) {
            return res.status(400).json({ message: 'Role must be user or admin' });
        }
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid user ID' });
        }

        const result = await userTransactions.withUserTransaction(req.user._id, async session => {
            const user = await User.findById(req.params.id, null, { session });
            if (!user) return { status: 404, body: { message: 'User not found' } };
            if (user.role === newRole) {
                return { status: 200, body: { message: 'User already has this role' } };
            }
            if (user.role === 'admin' && newRole === 'user') {
                const count = await User.countDocuments({ role: 'admin' }, { session });
                if (count <= 1) return { status: 409, body: { message: 'Cannot demote the last admin' } };
            }
            const previousRole = user.role;
            user.role = newRole;
            await user.save({ session });
            return {
                status: 200,
                body: {
                    message: 'User role updated successfully',
                    user: { _id: user._id, name: user.name, email: user.email, role: user.role },
                },
                previousRole,
            };
        }, { lockAdministrators: true, requireAdmin: true });

        if (result.previousRole !== undefined) {
            console.info('User role changed', {
                performedBy: String(req.user._id), targetUser: req.params.id,
                previousRole: result.previousRole, newRole, changedAt: new Date().toISOString(),
            });
        }
        return res.status(result.status).json(result.body);
    } catch (err) {
        console.error(err);
        if (err.name === 'CastError') return res.status(400).json({ message: 'Invalid user ID' });
        return res.status(err.status || 500).json({ message: err.status ? err.message : 'Server error' });
    }
};

module.exports = {
    getMyProfile,
    updateMyProfile,
    deleteMyAccount,
    getAllUsers, 
    getUserById,
    updateUserRole
}
