const express = require('express');
const db = require('../../database');
const router = express.Router();
module.exports = (app) => {
    app.use('/', router);
};

router.get('/feed', (req, res) => {
    const token = req.headers['x-authorization'];
    let userId;


    if (token) {
        const query = `
            SELECT user_id FROM users WHERE session_token = ?`;
        
        db.get(query, [token], (err, row) => {
            if (err) {
                console.error(err.message);
                return res.status(500).json({ error: 'Server Error' });
            }
            if (row) {
                userId = row.user_id; 
            }


            fetchFeed(userId, res);
        });
    } else {

        fetchFeed(null, res);
    }
});

function fetchFeed(userId, res) {
    let query;
    const params = [];

    if (userId) {

        query = `
            SELECT posts.post_id, posts.text, posts.date_published AS timestamp, 
                   users.user_id, users.first_name, users.last_name, users.username
            FROM posts
            JOIN users ON posts.author_id = users.user_id
            WHERE posts.author_id IN (
                SELECT user_id FROM followers WHERE follower_id = ?
            )
            OR posts.author_id = ?
            ORDER BY posts.date_published DESC`;
        params.push(userId, userId); 
    }else {
        query = `
            SELECT posts.post_id, posts.text, posts.date_published AS timestamp, 
                   users.user_id, users.first_name, users.last_name, users.username
            FROM posts
            JOIN users ON posts.author_id = users.user_id
            ORDER BY posts.date_published DESC`;
    }

    console.log("SQL Query: ", query);
    console.log("Parameters: ", params);

    db.all(query, params, (err, rows) => {
        if (err) {
            console.error('Database error: ', err.message);
            return res.status(500).json({ error: 'Server Error', details: err.message });
        }
        

        const formattedPosts = rows.map(row => ({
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
        }));

        const likePromises = formattedPosts.map(post => {
            return new Promise((resolve) => {
                const likeQuery = `
                    SELECT users.user_id, users.first_name, users.last_name, users.username
                    FROM likes
                    JOIN users ON likes.user_id = users.user_id
                    WHERE likes.post_id = ?`;

                db.all(likeQuery, [post.post_id], (err, likeRows) => {
                    if (err) {
                        console.error('Error fetching likes: ', err.message);
                        resolve([]); 
                    } else {
                        const likes = likeRows.map(likeRow => ({
                            user_id: likeRow.user_id,
                            first_name: likeRow.first_name,
                            last_name: likeRow.last_name,
                            username: likeRow.username
                        }));
                        post.likes = likes; 
                        resolve();
                    }
                });
            });
        });


        Promise.all(likePromises).then(() => {

            return res.status(200).json(formattedPosts);
        });
    });
}



