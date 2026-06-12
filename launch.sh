#!/bin/bash

echo "🚀 UNDERCITY LAUNCH PROTOCOL - PHASE 6"

MODE=${1:-dev}

if [ "$MODE" == "prod" ]; then
    echo "🔒 Starting PRODUCTION deployment..."
    
    # Validate ENV
    if [ ! -f backend/.env ]; then
        echo "❌ ERROR: backend/.env missing!"
        exit 1
    fi
    
    # Build and Run
    docker-compose -f docker-compose.yml -f docker-compose.prod.yml down
    docker-compose -f docker-compose.yml -f docker-compose.prod.yml build
    docker-compose -f docker-compose.yml -f docker-compose.prod.yml up -d
    
    echo "✅ Production launched at https://$(hostname -I | awk '{print $1}')"
    echo "📊 Monitoring: http://$(hostname -I | awk '{print $1}'):3001"
else
    echo "🔧 Starting DEVELOPMENT environment..."
    docker-compose -f docker-compose.yml -f docker-compose.dev.yml down
    docker-compose -f docker-compose.yml -f docker-compose.dev.yml up --build
    
    echo "✅ Dev mode running at http://localhost:80"
    echo "🖥️ Frontend: http://localhost:5173"
fi
