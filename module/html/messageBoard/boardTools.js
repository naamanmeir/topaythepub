function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
}

exports.escapeHtml = escapeHtml;

exports.fontControls = function (ui) {
    return `<div class="boardFontControls" data-save-error="${escapeHtml(ui.boardFontSaveError)}">
        <select id="boardFontSize" aria-label="${escapeHtml(ui.boardFontSize)}">
            <option value="small">${escapeHtml(ui.boardFontSmall)}</option>
            <option value="medium">${escapeHtml(ui.boardFontMedium)}</option>
            <option value="large">${escapeHtml(ui.boardFontLarge)}</option>
        </select>
        <button type="button" class="mBoardHelpButton" aria-label="${escapeHtml(ui.boardHelpTitle)}"
            aria-haspopup="dialog" aria-controls="mBoardHelpPanel" aria-expanded="false">?</button>
        <div class="mBoardHelpPanel" id="mBoardHelpPanel" role="dialog" aria-labelledby="mBoardHelpTitle" dir="auto" hidden>
            <div class="mBoardHelpHeader"><strong id="mBoardHelpTitle">${escapeHtml(ui.boardHelpTitle)}</strong>
                <button type="button" class="mBoardHelpClose" aria-label="${escapeHtml(ui.boardCloseViewer)}">×</button></div>
            <p class="mBoardHelpSummary">${escapeHtml(ui.boardHelpSummary)}</p>
            <div class="mBoardHelpList"></div>
            <div class="mBoardHelpStatus" role="status" data-error="${escapeHtml(ui.boardHelpLoadError)}"></div>
        </div>
        <span class="boardFontStatus" role="status"></span>
    </div>`;
};

exports.imageViewer = function (ui) {
    return `<dialog class="boardImageDialog" aria-label="${escapeHtml(ui.boardImageViewer)}"
        data-copy-success="${escapeHtml(ui.boardCopySuccess)}" data-copy-error="${escapeHtml(ui.boardCopyError)}"
        data-image-error="${escapeHtml(ui.boardImageError)}"
        data-share-label="${escapeHtml(ui.boardShareImage)}" data-share-confirm="${escapeHtml(ui.boardShareConfirm)}"
        data-share-pending="${escapeHtml(ui.boardSharePending)}" data-share-error="${escapeHtml(ui.boardShareError)}"
        data-share-copied="${escapeHtml(ui.boardShareCopied)}" data-share-copy-error="${escapeHtml(ui.boardShareCopyError)}">
        <div class="boardImagePanel">
            <div class="boardImageToolbar">
                <button type="button" data-image-action="zoom-out" aria-label="${escapeHtml(ui.boardZoomOut)}">${escapeHtml(ui.boardZoomOut)}</button>
                <button type="button" data-image-action="zoom-in" aria-label="${escapeHtml(ui.boardZoomIn)}">${escapeHtml(ui.boardZoomIn)}</button>
                <a data-image-action="download" download>${escapeHtml(ui.boardDownload)}</a>
                <button type="button" data-image-action="copy">${escapeHtml(ui.boardCopyImage)}</button>
                <button type="button" data-image-action="close">${escapeHtml(ui.boardCloseViewer)}</button>
            </div>
            <div class="boardImageViewport"><img alt="${escapeHtml(ui.boardImageViewer)}"></div>
            <div class="boardSharePanel" hidden>
                <p>${escapeHtml(ui.boardSharePublicNotice)}</p>
                <input class="boardShareLink" type="text" readonly aria-label="${escapeHtml(ui.boardShareLink)}">
                <button type="button" data-image-action="copy-link">${escapeHtml(ui.boardShareCopyLink)}</button>
                <button type="button" data-image-action="share-link" hidden>${escapeHtml(ui.boardShareLink)}</button>
            </div>
            <div class="boardImageStatus" role="status" aria-live="polite"></div>
        </div>
    </dialog>`;
};

exports.uploadStatus = function (ui) {
    return `<div class="boardUploadStatus" role="status" aria-live="polite"
        data-uploading="${escapeHtml(ui.boardUploadUploading)}"
        data-invalid="${escapeHtml(ui.boardUploadInvalid)}"
        data-unsupported="${escapeHtml(ui.boardUploadUnsupported)}"
        data-too-large="${escapeHtml(ui.boardUploadTooLarge)}"
        data-busy="${escapeHtml(ui.boardUploadBusy)}"
        data-failed="${escapeHtml(ui.boardUploadFailed)}"></div>`;
};

exports.presence = function (ui) {
    return `<span class="boardPresence" role="status" aria-live="polite"
        data-one="${escapeHtml(ui.boardSomeoneTyping)}"
        data-many="${escapeHtml(ui.boardPeopleTyping)}"
        data-chatbot="${escapeHtml(ui.otherSideIsTypingMessage)}"
        data-painter="${escapeHtml(ui.photobotIsPainting)}"
        data-painting="${escapeHtml(ui.photobotIsPaintingPainting)}"></span>`;
};
