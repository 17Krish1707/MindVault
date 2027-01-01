"""Celery application configured against MindVault's Redis broker."""

from celery import Celery

from app.core.config import settings

celery_app = Celery(
    "mindvault",
    broker=settings.resolved_celery_broker_url,
    backend=settings.resolved_celery_result_backend,
    include=["app.workers.tasks"],
)

celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="UTC",
    enable_utc=True,
    # Reliability: acknowledge only AFTER the task finishes so worker crashes re-queue.
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    # Fair scheduling: one heavy PDF/embedding job per worker process at a time.
    worker_prefetch_multiplier=1,
    broker_connection_retry_on_startup=True,
    # Avoid long hangs during enqueue when Redis is temporarily down.
    broker_transport_options={"socket_connect_timeout": 2, "socket_timeout": 2},
)
