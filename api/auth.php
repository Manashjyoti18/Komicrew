<?php
/**
 * Komicrew — Authentication API Endpoint
 * Handles secure user authentication, signup, session checks, and role management.
 */

declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/db.php';

@session_start();

// Signed stateless cookie helpers so auth persists on both PHP sessions and serverless runtimes
function authSecret(): string {
    return getenv('AUTH_SECRET') ?: 'komicrew_hmac_key_2026_v1';
}

function setAuthCookie(array $user): void {
    $payload = base64_encode(json_encode($user));
    $sig = hash_hmac('sha256', $payload, authSecret());
    $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    setcookie('komicrew_auth', $payload . '.' . $sig, [
        'expires'  => time() + 86400 * 30,
        'path'     => '/',
        'httponly' => true,
        'samesite' => 'Lax',
        'secure'   => $isHttps,
    ]);
}

function getAuthFromCookie(): ?array {
    $raw = $_COOKIE['komicrew_auth'] ?? '';
    if (!$raw || !str_contains($raw, '.')) return null;
    [$payload, $sig] = explode('.', $raw, 2);
    if (!hash_equals(hash_hmac('sha256', $payload, authSecret()), $sig)) return null;
    $decoded = json_decode(base64_decode($payload), true);
    return is_array($decoded) ? $decoded : null;
}

function clearAuthCookie(): void {
    setcookie('komicrew_auth', '', [
        'expires'  => time() - 3600,
        'path'     => '/',
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

$action = $_GET['action'] ?? ($_POST['action'] ?? 'me');
$input  = getJsonInput();
$pdo    = DB::connect();

// 1. Session Check
if ($action === 'me') {
    $sessionUser = $_SESSION['user'] ?? getAuthFromCookie();
    if ($sessionUser) {
        $_SESSION['user'] = $sessionUser;
        jsonSuccess(['user' => $sessionUser]);
    } else {
        jsonSuccess(['user' => null]);
    }
}

// 2. User & Admin Login
if ($action === 'login') {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        jsonError('Only POST requests allowed.', 405);
    }

    $login    = trim($input['login'] ?? ($input['username'] ?? ($input['email'] ?? '')));
    $password = (string)($input['password'] ?? '');

    if (empty($login) || empty($password)) {
        jsonError('Please provide your username/email and password.');
    }

    $cleanLogin = preg_replace('/^@/', '', strtolower($login));

    // Database Lookup for all users (including admin — no hardcoded credentials)
    try {
        $stmt = $pdo->prepare("SELECT * FROM users WHERE LOWER(username) = ? OR LOWER(email) = ? LIMIT 1");
        $stmt->execute([$cleanLogin, $cleanLogin]);
        $user = $stmt->fetch();

        if ($user) {
            // Only bcrypt verification — no plaintext or bypass
            $isMatch = password_verify($password, $user['password_hash']);

            if ($isMatch) {
                $userProfile = [
                    'id'         => (int)$user['id'],
                    'username'   => $user['username'],
                    'email'      => $user['email'],
                    'role'       => $user['role'] ?? 'reader',
                    'tier'       => $user['tier'] ?? 'Free',
                    'avatar_url' => $user['avatar_url'] ?: 'assets/img/avatar-user.jpg',
                    'bio'        => $user['bio'] ?? '',
                ];

                $_SESSION['user'] = $userProfile;
                $_SESSION['is_admin'] = ($userProfile['role'] === 'admin');
                setAuthCookie($userProfile);

                jsonSuccess([
                    'user'     => $userProfile,
                    'is_admin' => $_SESSION['is_admin'],
                    'token'    => 'usr_' . bin2hex(random_bytes(16))
                ], "Welcome back, @{$userProfile['username']}! 👋");
            }
        }

        jsonError('Invalid username or password. Please check your credentials.', 401);
    } catch (Exception $e) {
        jsonError("Authentication error: " . $e->getMessage(), 500);
    }
}

// 3. User Registration
if ($action === 'signup') {
    $username = trim($input['username'] ?? '');
    $email    = trim($input['email'] ?? '');
    $password = (string)($input['password'] ?? '');
    $role     = trim($input['role'] ?? 'creator');

    if (empty($username) || empty($email) || empty($password)) {
        jsonError('Please complete all fields (username, email, password).');
    }

    // Validate email format
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        jsonError('Please enter a valid email address.');
    }

    // Validate password strength (minimum 6 characters)
    if (strlen($password) < 6) {
        jsonError('Password must be at least 6 characters long.');
    }

    // Validate username format (3-60 chars, alphanumeric + underscores)
    $cleanUsername = preg_replace('/^@/', '', $username);
    if (strlen($cleanUsername) < 3 || strlen($cleanUsername) > 60) {
        jsonError('Username must be between 3 and 60 characters.');
    }
    if (!preg_match('/^[a-zA-Z0-9_]+$/', $cleanUsername)) {
        jsonError('Username can only contain letters, numbers, and underscores.');
    }

    try {
        // Check existing user
        $checkStmt = $pdo->prepare("SELECT id FROM users WHERE LOWER(username) = ? OR LOWER(email) = ? LIMIT 1");
        $checkStmt->execute([strtolower($cleanUsername), strtolower($email)]);
        if ($checkStmt->fetch()) {
            jsonError('Username or email already registered. Try signing in.');
        }

        $hash = password_hash($password, PASSWORD_BCRYPT);
        $tier = ($role === 'creator') ? 'Creator' : 'Free';

        $insertStmt = $pdo->prepare("
            INSERT INTO users (username, email, password_hash, role, tier, avatar_url, bio)
            VALUES (?, ?, ?, ?, ?, 'assets/img/avatar-user.jpg', 'Komicrew creator & reader')
        ");
        $insertStmt->execute([$cleanUsername, $email, $hash, $role, $tier]);
        $newId = (int)$pdo->lastInsertId();

        $newUser = [
            'id'         => $newId,
            'username'   => $cleanUsername,
            'email'      => $email,
            'role'       => $role,
            'tier'       => $tier,
            'avatar_url' => 'assets/img/avatar-user.jpg',
            'bio'        => 'Komicrew creator & reader',
        ];

        $_SESSION['user'] = $newUser;
        $_SESSION['is_admin'] = ($role === 'admin');
        setAuthCookie($newUser);

        jsonSuccess([
            'user'  => $newUser,
            'token' => 'usr_' . bin2hex(random_bytes(16))
        ], "Welcome to Komicrew, @{$cleanUsername}! 🚀 Account created.");
    } catch (Exception $e) {
        jsonError("Registration error: " . $e->getMessage(), 500);
    }
}

// 4. Logout
if ($action === 'logout') {
    $_SESSION = [];
    clearAuthCookie();
    if (ini_get("session.use_cookies")) {
        $params = session_get_cookie_params();
        @setcookie(session_name(), '', time() - 42000,
            $params["path"], $params["domain"],
            $params["secure"], $params["httponly"]
        );
    }
    @session_destroy();
    jsonSuccess([], "Signed out successfully.");
}

jsonError('Invalid auth action.');
