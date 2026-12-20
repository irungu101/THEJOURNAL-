from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsPublicationManager

from .storage import (
    ImageUploadError,
    StorageNotConfigured,
    public_storage_status,
    upload_image_to_storage,
)


class StudioImageUploadView(APIView):
    """Owner image upload endpoint. Returns a public URL; never stores on local disk."""

    permission_classes = (IsPublicationManager,)

    def get(self, request):
        return Response(public_storage_status())

    def post(self, request):
        upload = request.FILES.get("file") or request.FILES.get("image")
        if upload is None:
            return Response(
                {"detail": "Choose an image file to upload."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        folder = str(request.data.get("kind") or "shop")[:40]
        try:
            url = upload_image_to_storage(upload, folder=folder)
        except StorageNotConfigured as error:
            return Response({"detail": str(error)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        except ImageUploadError as error:
            return Response({"detail": str(error)}, status=status.HTTP_400_BAD_REQUEST)
        return Response({"url": url}, status=status.HTTP_201_CREATED)
