# Use Node 20
FROM node:20-slim

# Install required system tools
RUN apt-get update && apt-get install -y git procps \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Initialize package.json
RUN npm init -y

# Install dependencies
RUN npm install express body-parser

# Install Elementor MCP globally (IMPORTANT)
RUN npm install -g github:aguaitech/Elementor-MCP

# Copy server file
COPY server.js /app/server.js

EXPOSE 8080

CMD ["node", "server.js"]
