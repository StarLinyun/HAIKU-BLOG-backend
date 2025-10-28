const express = require('express');
const db = require('../../database');
const router = express.Router();
const jwt = require('jsonwebtoken');
const jwt_key = "123456"
const Filter = require('bad-words');
const filter = new Filter();

module.exports = (app) => {
    app.use('/', router);
};

const tokenValidationMiddleware = (req, res, next) => {
    const token = req.headers['x-authorization'];

    if (!token) {
        return res.status(401).json({ message: 'No authentication token provided.' });
    }

    db.get('SELECT user_id FROM users WHERE session_token = ?', [token], (err, row) => {
        if (err) {
            return res.status(500).json({ message: 'Internal server error, please try again later.' });
        }
        if (!row) {
            return res.status(401).json({ message: 'Invalid authentication token.' });
        }

        jwt.verify(token, jwt_key, (err, decoded) => {
            if (err) {
                return res.status(401).json({ message: 'Invalid authentication token.' });
            }

            const currentTime = Math.floor(Date.now() / 1000);
            if (currentTime > decoded.exp) {
                return res.status(401).json({ message: 'Authentication token has expired.' });
            }

            req.user = { id: decoded.user_id };
            next();
        });
    });
};



router.post('/posts', tokenValidationMiddleware, (req, res) => {
    const { text } = req.body;
    const authorId = req.user.id; 


    if (!text) {
        return res.status(400).json({ error: 'Text field is required.' });
    }


    if (filter.isProfane(text)) {
        return res.status(400).json({ error: "Please refrain from using vulgar language." });
    }


    const allowedFields = ['text'];
    const extraFields = Object.keys(req.body).filter(field => !allowedFields.includes(field));
    if (extraFields.length > 0) {
        return res.status(400).json({ error: 'Extra fields are not allowed.' });
    }


    const sql = 'INSERT INTO posts (text, date_published, author_id) VALUES (?, ?, ?)';
    const params = [text, Date.now(), authorId]; 


    db.run(sql, params, function (err) {
        if (err) {
            console.error(err.message); 
            return res.status(500).json({ error: 'Server error' });
        }

        res.status(201).json({ post_id: this.lastID }); 
    });
});




router.get('/posts/:post_id', (req, res) => {
    const postId = req.params.post_id;

    const sql = `SELECT p.post_id, p.text, p.date_published AS timestamp, 
                        u.user_id, u.first_name, u.last_name, u.username 
                 FROM posts p 
                 JOIN users u ON p.author_id = u.user_id 
                 WHERE p.post_id = ?`;

    db.get(sql, [postId], (err, row) => {
        if (err) {
            return res.status(500).json({ error: "Internal server error" });
        }
        if (!row) {
            return res.status(404).json({ error: "Post not found" });
        }

        const post = {
            post_id: row.post_id,
            timestamp: row.timestamp,
            text: row.text,
            author: {
                user_id: row.user_id,
                first_name: row.first_name,
                last_name: row.last_name,
                username: row.username
            },
            likes: []
        };

        const likesSql = `SELECT u.user_id, u.first_name, u.last_name, u.username 
                          FROM likes l 
                          JOIN users u ON l.user_id = u.user_id 
                          WHERE l.post_id = ?`;

        db.all(likesSql, [postId], (err, likesRows) => {
            if (!err) {
                post.likes = likesRows.map(like => ({
                    user_id: like.user_id,
                    first_name: like.first_name,
                    last_name: like.last_name,
                    username: like.username
                }));
            }
            res.status(200).json(post);
        });
    });
});


router.delete('/posts/:post_id', tokenValidationMiddleware, (req, res) => {
    const postId = req.params.post_id;
    const userId = req.user.id;


    const getPostAuthorSql = `SELECT author_id FROM posts WHERE post_id = ?`;
    db.get(getPostAuthorSql, [postId], (err, row) => {

        if (err) {
            return res.status(500).json({ error: "Internal server error" });
        }
        if (!row) {
            return res.status(404).json({ error: "Post not found" });
        }

        if (row.author_id !== userId) {
            return res.status(403).json({ error: "You can only delete your own posts" });
        }

        const deleteLikesSql = `DELETE FROM likes WHERE post_id = ?`;
        const deletePostSql = `DELETE FROM posts WHERE post_id = ?`;

        db.run(deleteLikesSql, [postId], function (err) {
            if (err) {
                return res.status(500).json({ error: "Internal server error" });
            }

            db.run(deletePostSql, [postId], function (err) {
                if (err) {
                    return res.status(500).json({ error: "Internal server error" });
                }
                res.status(200).json({ message: "Post deleted successfully." });
            });
        });
    });
});

router.patch('/posts/:post_id', tokenValidationMiddleware, (req, res) => {
    const postId = req.params.post_id;
    const userId = req.user.id;
    const { text } = req.body;

    if (!text) {
        return res.status(400).json({ error: "Bad Request. Please provide valid data." });
    }

    if (filter.isProfane(text)) {
        return res.status(400).json({ error: "Please refrain from using vulgar language." });
    }

    const allowedFields = ['text'];
    const requestFields = Object.keys(req.body);
    const hasExtraFields = requestFields.some(field => !allowedFields.includes(field));

    if (hasExtraFields) {
        return res.status(400).json({ error: "Bad Request. Extra fields are not allowed." });
    }


    const getPostAuthorSql = `SELECT author_id FROM posts WHERE post_id = ?`;
    db.get(getPostAuthorSql, [postId], (err, row) => {

        if (err) {
            return res.status(500).json({ error: "Internal server error" });
        }
        if (!row) {
            return res.status(404).json({ error: "Post not found" });
        }

        if (row.author_id !== userId) {
            return res.status(403).json({ error: "You can only update your own posts" });
        }

        const updatePostSql = `UPDATE posts SET text = ? WHERE post_id = ?`;
        db.run(updatePostSql, [text, postId], function (err) {
            if (err) {
                return res.status(500).json({ error: "Internal server error" });
            }
            res.status(200).json({ message: "Post updated successfully." });
        });
    });
});


router.post('/posts/:post_id/like', tokenValidationMiddleware, (req, res) => {
    const postId = req.params.post_id;
    const userId = req.user.id;

    const checkPostSql = `SELECT * FROM posts WHERE post_id = ?`;
    db.get(checkPostSql, [postId], (err, row) => {
        if (err) {
            return res.status(500).json({ error: "Internal server error" });
        }
        if (!row) {
            return res.status(404).json({ error: "Post not found" });
        }

        const checkLikeSql = `SELECT * FROM likes WHERE post_id = ? AND user_id = ?`;
        db.get(checkLikeSql, [postId, userId], (err, likeRow) => {
            if (err) {
                return res.status(500).json({ error: "Internal server error" });
            }
            if (likeRow) {
                return res.status(403).json({ error: "You have already liked this post" });
            }

            const insertLikeSql = `INSERT INTO likes (post_id, user_id) VALUES (?, ?)`;
            db.run(insertLikeSql, [postId, userId], function (err) {
                if (err) {
                    return res.status(500).json({ error: "Internal server error" });
                }
                res.status(200).json({ message: "Post liked successfully." });
            });
        });
    });
});

router.delete('/posts/:post_id/like', tokenValidationMiddleware, (req, res) => {
    const postId = req.params.post_id;
    const userId = req.user.id;

    const checkPostSql = `SELECT * FROM posts WHERE post_id = ?`;
    db.get(checkPostSql, [postId], (err, row) => {
        if (err) {
            return res.status(500).json({ error: "Internal server error" });
        }
        if (!row) {
            return res.status(404).json({ error: "Post not found" });
        }

        const checkLikeSql = `SELECT * FROM likes WHERE post_id = ? AND user_id = ?`;
        db.get(checkLikeSql, [postId, userId], (err, likeRow) => {
            if (err) {
                return res.status(500).json({ error: "Internal server error" });
            }
            if (!likeRow) {
                return res.status(403).json({ error: "You can not unlike a post that you have not yet liked" });
            }

            const deleteLikeSql = `DELETE FROM likes WHERE post_id = ? AND user_id = ?`;
            db.run(deleteLikeSql, [postId, userId], function (err) {
                if (err) {
                    return res.status(500).json({ error: "Internal server error" });
                }
                res.status(200).json({ message: "Post unliked successfully." });
            });
        });
    });
});
