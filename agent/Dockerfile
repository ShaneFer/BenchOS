FROM python:3.12-slim
WORKDIR /worker
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY agent.py hardware.py ./
USER 65534
ENTRYPOINT ["python","-u","agent.py","--simulate"]
