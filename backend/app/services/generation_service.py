"""Grounded answer generation using the official Google Gen AI Python SDK."""

from app.core.config import settings
from app.services.retrieval_service import RetrievedChunk

INSUFFICIENT_CONTEXT_ANSWER = (
    "I could not find relevant content in the selected documents to answer your question."
)


class GenerationError(Exception):
    """Safe, provider-agnostic error raised when answer generation fails."""


def build_rag_prompt(question: str, chunks: list[RetrievedChunk]) -> str:
    """Build a clear grounding prompt containing only retrieved source excerpts."""
    context_blocks: list[str] = []
    for idx, chunk in enumerate(chunks, start=1):
        context_blocks.append(
            f"[Source {idx}] Document: {chunk.original_filename} | Page: {chunk.page_number}\n"
            f"{chunk.content}"
        )

    context_text = "\n\n".join(context_blocks)
    return (
        "You are MindVault, a careful research assistant.\n"
        "Answer the user's question using ONLY the provided document excerpts below.\n"
        "Rules:\n"
        "- Do not use outside knowledge or invent facts.\n"
        "- Cite supporting excerpts inline using their bracketed labels (e.g., [Source 1]).\n"
        "- If multiple sources conflict or disagree, explicitly acknowledge the conflict and "
        "attribute each claim to its source instead of silently choosing one.\n"
        "- If the excerpts provide only partial evidence, clearly separate supported facts "
        "from what is missing or uncertain.\n"
        "- If the excerpts do not contain enough information to answer, clearly state that "
        "the provided documents do not contain enough evidence.\n"
        "- Do not fabricate citations, document names, or page numbers.\n"
        "- Keep the answer concise, accurate, and directly tied to the context.\n\n"
        f"CONTEXT:\n{context_text}\n\n"
        f"QUESTION:\n{question.strip()}\n\n"
        "ANSWER:"
    )


def _call_gemini(prompt: str) -> str:
    """Call Gemini using the official ``google-genai`` SDK."""
    if settings.gemini_api_key is None:
        raise GenerationError("Answer generation is not configured on the server")

    api_key = settings.gemini_api_key.get_secret_value().strip()
    if not api_key:
        raise GenerationError("Answer generation is not configured on the server")

    try:
        from google import genai

        client = genai.Client(api_key=api_key)
        response = client.models.generate_content(
            model=settings.gemini_model,
            contents=prompt,
        )
    except GenerationError:
        raise
    except Exception as exc:
        raise GenerationError(
            "Unable to generate an answer right now. Please try again later."
        ) from exc

    text = getattr(response, "text", None)
    if not isinstance(text, str) or not text.strip():
        raise GenerationError("The language model returned an empty answer")

    return text.strip()


def generate_answer(question: str, chunks: list[RetrievedChunk]) -> str:
    """Generate a grounded answer from retrieved document chunks."""
    if not chunks:
        return INSUFFICIENT_CONTEXT_ANSWER

    prompt = build_rag_prompt(question, chunks)
    return _call_gemini(prompt)
