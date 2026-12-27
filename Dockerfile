FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DERIV_DB_PATH=/data/deriv_ticks.sqlite3

WORKDIR /app
COPY collector/requirements.txt /app/collector/requirements.txt
RUN pip install --no-cache-dir -r /app/collector/requirements.txt
COPY collector /app/collector

RUN mkdir -p /data
EXPOSE 8000
CMD ["uvicorn", "collector.service:app", "--host", "0.0.0.0", "--port", "8000"]
