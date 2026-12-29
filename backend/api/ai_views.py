"""Optional, text-only assistant. No tools or access to saved servers."""

import os

from rest_framework.decorators import api_view, throttle_classes
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle


class ChatThrottle(UserRateThrottle):
    scope = 'ai'


@api_view(['POST'])
@throttle_classes([ChatThrottle])
def ai_chat(request):
    messages = request.data.get('messages')
    if not isinstance(messages, list) or not 1 <= len(messages) <= 5:
        return Response({'error': 'Ожидается до пяти сообщений'}, status=400)
    history = [
        {
            'role': 'system',
            'content': 'Ты консультант CommandX. Отвечай на русском. Объясняй риски команд. Не запрашивай секреты.',
        }
    ]
    for item in messages:
        if not isinstance(item, dict):
            return Response({'error': 'Некорректное сообщение'}, status=400)
        if item.get('role') == 'system':
            continue
        content = item.get('content')
        if (
            item.get('role') not in ('user', 'assistant')
            or not isinstance(content, str)
            or not 0 < len(content.strip()) <= 8000
        ):
            return Response({'error': 'Проверьте текст сообщения (до 8000 символов)'}, status=400)
        history.append({'role': item['role'], 'content': content})
    if history[-1]['role'] != 'user':
        return Response({'error': 'Введите вопрос'}, status=400)
    if not os.getenv('OPENAI_API_KEY') or not os.getenv('OPENAI_MODEL'):
        return Response(
            {'error': 'Ассистент отключён. Настройте OPENAI_API_KEY и OPENAI_MODEL.'}, status=503
        )
    from openai import OpenAI, OpenAIError

    try:
        with OpenAI(timeout=30, max_retries=0) as client:
            result = client.chat.completions.create(
                model=os.environ['OPENAI_MODEL'], messages=history, max_completion_tokens=1200
            )
            if result.choices and result.choices[0].message.content:
                return Response({'success': True, 'response': result.choices[0].message.content})
    except OpenAIError:
        pass
    return Response({'error': 'Ассистент временно недоступен'}, status=502)
