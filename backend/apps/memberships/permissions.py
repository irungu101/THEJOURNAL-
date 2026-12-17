from apps.accounts.permissions import (
    IsAuthenticatedReader,
    IsPublicationManager,
)

IsPublicationOwnerOrAdmin = IsPublicationManager
