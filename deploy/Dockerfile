# Pocket Companion 2.2 — container build (single service, HTTP on 7474).
# Put your config in ./data/config.yaml (generated from config.portable.example.yaml
# on first run) and your TLS cert/key in ./certs/ for the HTTPS proxy.
FROM python:3.12-slim

WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 KPC_DATA_DIR=/app/data KPC_CERT_DIR=/app/certs

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY . .
RUN mkdir -p /app/data /app/certs /app/backups && chmod +x /app/run.py /app/run_tls.py

EXPOSE 7474 7475
# The container runs the HTTP app. Run a second process/container with
# `python run_tls.py` if you want the bundled TLS proxy, or use a reverse proxy.
CMD ["python", "run.py"]
