const express = require('express');
const db = require('../../database');
const router = express.Router();
const jwt = require('jsonwebtoken');
const jwt_key = "123456"

module.exports = (app) => {
    app.use('/', router);
};

const tokenValidationMiddleware = (req, res, next) => {
    const token = req.headers['x-authorization'];
    

    if (!token) {
        return res.status(401).json({ message: 'Authentication token not provided.' });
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

router.get('/users/:user_id', (req, res) => {

    const userId = parseInt(req.params.user_id);


    if (isNaN(userId) || userId <= 0) {
        return res.status(400).json({ message: 'Invalid user ID' });
    }


    const query = `
        SELECT u.user_id, u.first_name, u.last_name, u.username,
               (SELECT json_group_array(json_object('user_id', f.follower_id, 'first_name', fu.first_name, 'last_name', fu.last_name, 'username', fu.username))
                FROM followers f 
                JOIN users fu ON fu.user_id = f.follower_id 
                WHERE f.user_id = u.user_id) AS followers,
               
               (SELECT json_group_array(json_object('user_id', f.user_id, 'first_name', fu.first_name, 'last_name', fu.last_name, 'username', fu.username))
                FROM followers f 
                JOIN users fu ON fu.user_id = f.user_id 
                WHERE f.follower_id = u.user_id) AS following,

               (SELECT json_group_array(json_object('post_id', p.post_id, 'timestamp', p.date_published, 'text', p.text, 
                    'author', json_object('user_id', au.user_id, 'first_name', au.first_name, 'last_name', au.last_name, 'username', au.username),
                    'likes', (SELECT json_group_array(json_object('user_id', lu.user_id, 'first_name', lu.first_name, 'last_name', lu.last_name, 'username', lu.username))
                              FROM likes l 
                              JOIN users lu ON lu.user_id = l.user_id 
                              WHERE l.post_id = p.post_id)
                ))
                FROM posts p 
                JOIN users au ON au.user_id = p.author_id 
                WHERE p.author_id = u.user_id) AS posts
        FROM users u
        WHERE u.user_id = ?
    `;

    db.get(query, [userId], (err, user) => {
        if (err) {
            return res.status(500).json({ message: 'Database error' });
        }


        if (user) {

            user.followers = user.followers ? JSON.parse(user.followers) : [];
            user.following = user.following ? JSON.parse(user.following) : [];
            user.posts = user.posts ? JSON.parse(user.posts) : [];


            res.status(200).json(user);
        } else {

            res.status(404).json({ message: 'User not found' });
        }
    });
});

router.post('/users/:user_id/follow', tokenValidationMiddleware, (req, res) => {
    const userIdToFollow = parseInt(req.params.user_id);
    const loggedInUserId = req.user.id;

    if (isNaN(userIdToFollow) || userIdToFollow <= 0) {
        return res.status(400).json({ message: 'Invalid user ID.' });
    }


    db.get('SELECT * FROM users WHERE user_id = ?', [userIdToFollow], (err, row) => {
        if (err) {
            return res.status(500).json({ message: 'Internal server error, please try again later.' });
        }
        
        if (!row) {
            return res.status(404).json({ message: 'Target user not found.' });
        }


        db.get('SELECT * FROM followers WHERE user_id = ? AND follower_id = ?', [userIdToFollow, loggedInUserId], (err, row) => {
            if (err) {
                return res.status(500).json({ message: 'Internal server error, please try again later.' });
            }


            if (row) {
                return res.status(403).json({ message: 'You are already following this user.' });
            }

            db.run('INSERT INTO followers (user_id, follower_id) VALUES (?, ?)', [userIdToFollow, loggedInUserId], function (err) {
                if (err) {
                    return res.status(500).json({ message: 'Server error, please try again later.' });
                }
                
                return res.status(200).json({ message: 'Successfully followed the user.' });
            });
        });
    });
});


router.delete('/users/:user_id/follow', tokenValidationMiddleware, (req, res) => {
    const userIdToUnfollow = parseInt(req.params.user_id);
    const loggedInUserId = req.user.id;

    if (isNaN(userIdToUnfollow) || userIdToUnfollow <= 0) {
        return res.status(400).json({ message: 'Invalid user ID.' });
    }


    db.get('SELECT * FROM users WHERE user_id = ?', [userIdToUnfollow], (err, row) => {
        if (err) {
            return res.status(500).json({ message: 'Internal server error, please try again later.' });
        }
        
        if (!row) {
            return res.status(404).json({ message: 'Target user not found.' });
        }


        db.get('SELECT * FROM followers WHERE user_id = ? AND follower_id = ?', [userIdToUnfollow, loggedInUserId], (err, row) => {
            if (err) {
                return res.status(500).json({ message: 'Internal server error, please try again later.' });
            }


            if (!row) {
                return res.status(403).json({ message: 'You are not following this user.' });
            }


            db.run('DELETE FROM followers WHERE user_id = ? AND follower_id = ?', [userIdToUnfollow, loggedInUserId], function (err) {
                if (err) {
                    return res.status(500).json({ message: 'Server error, please try again later.' });
                }
                
                return res.status(200).json({ message: 'Successfully unfollowed the user.' });
            });
        });
    });
});


router.get('/search', (req, res) => {
    const query = req.query.q;


    if (!query || typeof query !== 'string' || query.trim() === '') {

        db.all('SELECT user_id, first_name, last_name, username FROM users', [], (err, rows) => {
            if (err) {
                return res.status(500).json({ message: 'Server error, please try again later.' });
            }
            return res.status(200).json(rows);
        });
    } else {

        const sql = `
            SELECT user_id, first_name, last_name, username 
            FROM users 
            WHERE first_name LIKE ? OR last_name LIKE ? OR username LIKE ?`;
        

        const params = [`%${query}%`, `%${query}%`, `%${query}%`];


        db.all(sql, params, (err, rows) => {
            if (err) {
                return res.status(500).json({ message: 'Server error, please try again later.' });
            }

            return res.status(200).json(rows);
        });
    }
});
