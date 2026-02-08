FROM python:3.13-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY shared/ ./shared/
COPY services/main-backend/ ./services/main-backend/
ENV PORT=8080
ENV GOOGLE_CLOUD_LOCATION=global
EXPOSE 8080
CMD uvicorn main:app --app-dir services/main-backend --host 0.0.0.0 --port ${PORT}
