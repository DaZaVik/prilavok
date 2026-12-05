class DomainError(Exception):
    def __init__(self, status: int, code: str, message: str, **context):
        self.status = status
        self.detail = {"code": code, "message": message, **context}
        super().__init__(message)
