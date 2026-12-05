const mongoose = require('mongoose');
const Message = require('../models/Message');
const Claim = require('../models/Claim');

const Post = require('../models/Post');
const userTransactions = require('../db/userTransactions');

// check claim permission
const canAccessClaim = async (claim, userId) => {
    const isClaimant = String(claim.userId) === String(userId);

    if (isClaimant) {
        return true;
    }
    const post = await Post.findById(claim.postId);

    if (!post) {
        return false;
    }

    const isPostOwner = String(post.user) === String(userId);
    return isPostOwner;
};


// create new message
const createMessage = async (req, res) => {
    let session;

    try {
        const userId = req.user?._id;
        const { claimId } = req.params;
        const { content } = req.body || {};

        if (!userId) {
            return res.status(401).json({
                message: 'Authentication required'
            });
        }

        if (!mongoose.isValidObjectId(claimId)) {
            return res.status(400).json({
                message: 'Invalid claim Id'
            });
        }

        if (
            typeof content !== 'string' ||
            !content.trim() ||
            content.trim().length > 5000
        ) {
            return res.status(400).json({
                message: 'Message must contain 1-5000 characters'
            });
        }

        session = await mongoose.startSession();

        const result = await session.withTransaction(async () => {
            await userTransactions.lockUser(userId, session);
            const claim = await Claim.findById(claimId)
                .session(session);

            if (!claim) {
                return {
                    status: 404,
                    body: { message: 'Claim not found' }
                };
            }

            const post = await Post.findById(claim.postId)
                .session(session);

            if (!post) {
                return {
                    status: 404,
                    body: { message: 'Post not found' }
                };
            }

            const isClaimant =
                String(claim.userId) === String(userId);

            const isPostOwner =
                String(post.user) === String(userId);

            if (!isClaimant && !isPostOwner) {
                return {
                    status: 403,
                    body: { message: 'Access Denied' }
                };
            }

            // Coordinate message creation with concurrent claim deletion.
            await Claim.updateOne(
                { _id: claim._id },
                { $inc: { __v: 1 } },
                { session, timestamps: false }
            );

            const [message] = await Message.create(
                [
                    {
                        claimId,
                        senderId: userId,
                        content: content.trim()
                    }
                ],
                { session }
            );

            return {
                status: 201,
                body: message
            };
        });

        return res.status(result.status).json(result.body);

    } catch (err) {
        console.error('Create message error', err);

        if (err.status) {
            return res.status(err.status).json({ message: err.message });
        }
        if (err.name === 'ValidationError') {
            return res.status(400).json({
                message: 'Invalid message data'
            });
        }

        return res.status(500).json({
            message: 'Server error'
        });

    } finally {
        if (session) {
            await session.endSession();
        }
    }
};

// messages for claim
const getMessagesByClaim = async (req, res) => {
    try {
        const userId = req.user?._id;
        const { claimId } = req.params;

        if (!userId) {
            return res.status(401).json({
                message: 'Authentication required'
            });
        }

        if (!mongoose.isValidObjectId(claimId)) {
            return res.status(400).json({
                message: 'Invalid claim Id'
            });
        }

        const claim = await Claim.findById(claimId);

        if(!claim) {
            return res.status(404).json({
                message: 'Claim not found'
            });
        }

        if (!(await canAccessClaim(claim, userId))) {
            return res.status(403).json({
                message: 'Access denied'
            });
        }

        const messages = await Message.find({ claimId })
            .sort({ createdAt: 1 })
            .limit(100);

        return res.status(200).json(messages);
    } catch (err) {
        console.error('Get messages error:', err);

        return res.status(500).json({
            message: 'Server error'
        });
    }
};

// mark message as read
const markMessageAsRead = async (req, res) => {
     try {
        const userId = req.user?._id;
        const { messageId } = req.params;

        if(!userId) {
            return res.status(401).json({
                message: 'Authentication required'
            });
        }

        if (!mongoose.isValidObjectId(messageId)) {
            return res.status(400).json({
                message: 'Invalid message ID'
            });
        }

        const message = await Message.findById(messageId);

        if (!message) {
            return res.status(404).json({
                message: 'Message not found'
            });
        }

        const claim = await Claim.findById(message.claimId) 

        if (!claim || !(await canAccessClaim(claim, userId))) {
            return res.status(403).json({
                message: 'Access denied'
            });
        }

        if (message.senderId.toString() === userId.toString()) {
            return res.status(403).json({
                message: 'Cannot mark your own message as read'
            });
        }

        // only set readAt the first time
        const updateMessage = await Message.findOneAndUpdate(
            {
                _id: messageId,
                readAt: null
            },
            {
                $set: { readAt: new Date() }
            },
            {
                new: true,
                runValidators: true
            }
        );
        return res.status(200).json(
            updateMessage || message
        );
    } catch (err) {
        console.error('Mark read error:', err);

        return res.status(500).json({
            message: 'Server error'
        });
     }
};

// delete message
const deleteMessage = async (req, res) => {
    try {
        await req.message.deleteOne();

        return res.status(200).json({
            message: 'Message deleted'
        });
    } catch (err) {
        console.error('Delete message error:', err);

        return res.status(500).json({
            message: 'Server error'
        });
    }
};

module.exports = {
    createMessage,
    getMessagesByClaim,
    markMessageAsRead,
    deleteMessage
}
