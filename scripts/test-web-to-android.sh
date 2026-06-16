#!/bin/bash

# Web -> Android 文件传输测试脚本
# 使用方法: ./test-web-to-android.sh [ANDROID_IP]

ANDROID_IP=${1:-192.168.1.120}
PORT=53317
BASE_URL="http://${ANDROID_IP}:${PORT}"

echo "=========================================="
echo "Web -> Android 文件传输测试"
echo "目标: ${BASE_URL}"
echo "=========================================="

# 1. 测试 ping 接口
echo ""
echo "1. 测试 /api/ping (检测设备在线)"
echo "------------------------------------------"
PING_RESPONSE=$(curl -s --connect-timeout 5 "${BASE_URL}/api/ping" 2>&1)
if [ $? -eq 0 ]; then
    echo "✓ 设备在线"
    echo "响应: ${PING_RESPONSE}"
else
    echo "✗ 设备离线或连接失败"
    echo "请检查:"
    echo "  - Android 应用是否在前台运行"
    echo "  - IP 地址是否正确: ${ANDROID_IP}"
    echo "  - 手机和电脑是否在同一 WiFi 网络"
    exit 1
fi

# 2. 测试 CORS 预检
echo ""
echo "2. 测试 CORS 预检请求"
echo "------------------------------------------"
CORS_RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" -X OPTIONS "${BASE_URL}/api/send" \
    -H "Origin: http://localhost:8081" \
    -H "Access-Control-Request-Method: POST" \
    -H "Access-Control-Request-Headers: Content-Type" 2>&1)
if [ "${CORS_RESPONSE}" = "204" ]; then
    echo "✓ CORS 预检成功 (204)"
else
    echo "✗ CORS 预检失败 (HTTP ${CORS_RESPONSE})"
fi

# 3. 发送文件元数据
echo ""
echo "3. 测试 /api/send (发送文件元数据)"
echo "------------------------------------------"
SEND_RESPONSE=$(curl -s -X POST "${BASE_URL}/api/send" \
    -H "Content-Type: application/json" \
    -d '{
        "deviceId": "test-web-client",
        "deviceName": "Test Web Client",
        "files": [
            {"id": "file-1", "name": "test.txt", "size": 100, "mimeType": "text/plain"},
            {"id": "file-2", "name": "test.json", "size": 200, "mimeType": "application/json"}
        ]
    }' 2>&1)

SESSION_ID=$(echo "${SEND_RESPONSE}" | grep -o '"sessionId":"[^"]*"' | cut -d'"' -f4)
if [ -n "${SESSION_ID}" ]; then
    echo "✓ 发送请求成功"
    echo "Session ID: ${SESSION_ID}"
    echo "响应: ${SEND_RESPONSE}"
    echo ""
    echo ">>> 请在 Android 设备上检查是否弹出接收确认 <<<"
else
    echo "✗ 发送请求失败"
    echo "响应: ${SEND_RESPONSE}"
    exit 1
fi

# 4. 上传文件 (模拟 multipart/form-data)
echo ""
echo "4. 测试 /api/upload (上传文件)"
echo "------------------------------------------"
BOUNDARY="----WebKitFormBoundary$(date +%s)"
UPLOAD_BODY=$(cat <<EOF
--${BOUNDARY}\r
Content-Disposition: form-data; name="sessionId"\r
\r
${SESSION_ID}\r
--${BOUNDARY}\r
Content-Disposition: form-data; name="file"; filename="test.txt"\r
Content-Type: text/plain\r
\r
This is a test file content.
Line 2 of test file.
--${BOUNDARY}--\r
EOF
)

UPLOAD_RESPONSE=$(curl -s -X POST "${BASE_URL}/api/upload" \
    -H "Content-Type: multipart/form-data; boundary=${BOUNDARY}" \
    --data-binary @- <<< "${UPLOAD_BODY}" 2>&1)

if echo "${UPLOAD_RESPONSE}" | grep -q '"success":true'; then
    echo "✓ 文件上传成功"
    echo "响应: ${UPLOAD_RESPONSE}"
else
    echo "✗ 文件上传失败"
    echo "响应: ${UPLOAD_RESPONSE}"
fi

# 5. 检查 Android 日志
echo ""
echo "5. 检查 Android 日志"
echo "------------------------------------------"
echo "最近的 ReactNativeJS 日志:"
adb logcat -d -t 20 ReactNativeJS:I *:S 2>/dev/null || echo "(无法读取日志，请确保 adb 连接)"

echo ""
echo "=========================================="
echo "测试完成"
echo "=========================================="
