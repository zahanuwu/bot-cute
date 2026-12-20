FROM eclipse-temurin:17-jre-alpine

# Cài đặt Node.js, Python3 và các công cụ cần thiết
RUN apk add --no-cache nodejs npm python3 py3-pip curl bash

WORKDIR /app

# Tải sẵn Lavalink v4 vào thư mục /app/lavalink
RUN mkdir -p /app/lavalink && \
    curl -L https://github.com -o /app/lavalink/Lavalink.jar

# Copy toàn bộ mã nguồn repo vào /app
COPY . .

# Cài thư viện cho các bot (chỉnh lại đường dẫn nếu bạn có thêm bot khác)
RUN if [ -f "bot-room/package.json" ]; then cd bot-room && npm install; fi && \
    if [ -f "requirements.txt" ]; then pip3 install --no-cache-dir -r requirements.txt --break-system-packages; fi

# Tạo script khởi chạy Lavalink trước, chờ 15 giây rồi chạy bot
RUN printf '#!/bin/bash\n\
cd /app/lavalink && java -Xmx256m -jar Lavalink.jar &\n\
sleep 15\n\
cd /app/bot-room && node index.js\n' > /app/start.sh && chmod +x /app/start.sh

CMD ["/app/start.sh"]
