const express = require('express');
const bodyParser = require('body-parser');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');

const app = express();
app.use(bodyParser.json());

/**
 * ACTIVE SESSIONS MAP
 * sessionId -> { process, res, buffer }
 */
const sessions = new Map();

/**
 * 1️⃣ SSE CONNECTION ENDPOINT
 */
app.get('/sse', (req, res) => {
    const { target_url, username, password } = req.query;

    if (!target_url || !username || !password) {
        return res.status(400).send("Missing target_url, username, or password");
    }

    const sessionId = randomUUID();
    console.log(`[${sessionId}] New session for ${target_url}`);

    // SSE Headers
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    // Tell client where to POST messages
    const endpointUrl = `/message?sessionId=${sessionId}`;
    res.write(`event: endpoint\ndata: ${endpointUrl}\n\n`);

    /**
     * 🚀 SPAWN MCP PROCESS (NO NPX)
     * Using direct binary execution (linked globally)
     */
    const mcpProcess = spawn('elementor-mcp', ['--stdio'], {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: {
            ...process.env,
            WP_URL: target_url,
            WP_APP_USER: username,
            WP_APP_PASSWORD: password
        }
    });

    let buffer = '';

    /**
     * Handle MCP STDOUT
     */
    mcpProcess.stdout.on('data', (data) => {
        const chunk = data.toString();
        console.log(`[${sessionId}] RAW STDOUT:`, chunk);

        buffer += chunk;
        const lines = buffer.split('\n');
        buffer = lines.pop();

        lines.forEach(line => {
            if (line.trim()) {
                res.write(`event: message\ndata: ${line}\n\n`);
            }
        });
    });

    /**
     * Handle MCP STDERR
     */
    mcpProcess.stderr.on('data', (data) => {
        const errorMsg = data.toString();
        console.error(`[${sessionId}] MCP ERROR:`, errorMsg);

        // Send error back to client
        res.write(`event: error\ndata: ${errorMsg}\n\n`);
    });

    /**
     * Handle Process Exit
     */
    mcpProcess.on('exit', (code) => {
        console.log(`[${sessionId}] MCP exited with code ${code}`);
        sessions.delete(sessionId);
        res.end();
    });

    /**
     * Store session
     */
    sessions.set(sessionId, {
        process: mcpProcess,
        res,
        buffer
    });

    /**
     * Cleanup on client disconnect
     */
    req.on('close', () => {
        console.log(`[${sessionId}] Client disconnected`);
        if (sessions.has(sessionId)) {
            mcpProcess.kill();
            sessions.delete(sessionId);
        }
    });
});


/**
 * 2️⃣ MESSAGE ENDPOINT
 */
app.post('/message', (req, res) => {
    const sessionId = req.query.sessionId;
    const session = sessions.get(sessionId);

    if (!session) {
        return res.status(404).send("Session not found");
    }

    try {
        const jsonRpcMessage = JSON.stringify(req.body) + "\n";

        console.log(`[${sessionId}] Sending to MCP:`, jsonRpcMessage);

        session.process.stdin.write(jsonRpcMessage);

        res.status(200).send("accepted");
    } catch (err) {
        console.error(`[${sessionId}] Write failed:`, err);
        res.status(500).send("Failed to write to MCP");
    }
});


/**
 * Health Check
 */
app.get('/', (req, res) => {
    res.send("Multi-Tenant MCP Gateway Running");
});


const PORT = 8080;
app.listen(PORT, () => {
    console.log(`🚀 Gateway running on port ${PORT}`);
});
