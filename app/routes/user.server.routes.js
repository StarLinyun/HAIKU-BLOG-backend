const express = require('express');
const db = require('../../database');
const router = express.Router();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const jwt_key = "123456"
module.exports = (app) => {
    app.use('/', router);
};

const validateUser = (req, res, next) => {
    const { first_name, last_name, username, password } = req.body;

    if (!first_name) {
        return res.status(400).json({ error_message: "First name cannot be empty." });
    }

    if (!last_name) {
        return res.status(400).json({ error_message: "Last name cannot be empty." });
    }

    if (!username) {
        return res.status(400).json({ error_message: "Username cannot be empty." });
    }

    if (!password) {
        return res.status(400).json({ error_message: "Password cannot be empty." });
    }

    const passwordPattern = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,16}$/;
    if (!passwordPattern.test(password)) {
        return res.status(400).json({
            error_message:
                "Password must be 8-16 characters long and include at least one uppercase letter, one lowercase letter, one number, and one special character."
        });
    }

    next();
};

const validateCredentialsAndFields = (req, res, next) => {
    const { username, password } = req.body;

    if (!username || !password) {
        return res.status(400).json({ error_message: "Username and password cannot be empty." });
    }

    const allowedFields = ['username', 'password'];
    const extraFields = Object.keys(req.body).filter(field => !allowedFields.includes(field));

    if (extraFields.length > 0) {
        return res.status(400).json({ error_message: `Unexpected fields: ${extraFields.join(', ')}` });
    }

    next();
};


router.post('/users', validateUser, (req, res) => {

    const { first_name, last_name, username, password } = req.body;

    const sqlCheckUsername = 'SELECT * FROM users WHERE username = ?';
    db.get(sqlCheckUsername, [username], (err, row) => {
        if (err) {
            return res.status(500).json({ error_message: "Server Error" });
        }
        if (row) {
            return res.status(400).json({ error_message: "Username already exists." });
        }

        bcrypt.genSalt(10, (err, salt) => {
            if (err) {
                return res.status(500).json({ error_message: "Server Error" });
            }

            bcrypt.hash(password, salt, (err, hash) => {
                if (err) {
                    return res.status(500).json({ error_message: "Server Error" });
                }

                const sql = 'INSERT INTO users (first_name, last_name, username, salt, password) VALUES (?, ?, ?, ?, ?)';
                const params = [first_name, last_name, username, salt, hash];

                db.run(sql, params, function (err) {
                    if (err) {
                        return res.status(400).json({ error_message: err.message });
                    }
                    res.status(201).json({ user_id: this.lastID });
                });
            });
        });
    });
});

router.post('/login', validateCredentialsAndFields, (req, res) => {
    const { username, password } = req.body;

    const sql = 'SELECT user_id, password, salt FROM users WHERE username = ?';
    const params = [username];

    db.get(sql, params, (err, row) => {

        if (err) {
            return res.status(500).json({ error_message: "Server Error" });
        }

        if (!row) {
            return res.status(400).json({ error_message: "Invalid username or password." });
        }

        bcrypt.compare(password, row.password, (bcryptErr, isPasswordValid) => {
            if (bcryptErr) {
                return res.status(500).json({ error_message: "Server Error" });
            }
            if (!isPasswordValid) {
                return res.status(400).json({ error_message: "Invalid username or password." });
            }

            const sessionToken = jwt.sign({ user_id: row.user_id }, jwt_key, { expiresIn: '60d' });
            const updateSql = 'UPDATE users SET session_token = ? WHERE user_id = ?';
            const updateParams = [sessionToken, row.user_id];

            db.run(updateSql, updateParams, function (updateErr) {
                if (updateErr) {
                    return res.status(500).json({ error_message: "Could not update session token." });
                }

                res.json({
                    user_id: row.user_id,
                    session_token: sessionToken
                });
            });
        });
    });
});

router.post('/logout', (req, res) => {
    const sessionToken = req.headers['x-authorization'];

    if (!sessionToken) {
        return res.status(401).json({ error_message: 'Unauthorised' });
    }

    db.run(`UPDATE users SET session_token = NULL WHERE session_token = ?`, [sessionToken], function (err) {
        if (err) {
            return res.status(500).json({ error_message: 'Database error' });
        }

        if (this.changes === 0) {
            return res.status(401).json({ error_message: 'Unauthorised' });
        }

        return res.json({ message: 'Successfully logged out' });
    });
});



