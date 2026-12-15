const result = await response.json();

  if (!response.ok) {
    throw new Error(result.error || `Ошибка сервера: ${response.status}`);
    throw new Error(
      result.error || `Ошибка сервера: ${response.status}`
    );
  }

  return result;
