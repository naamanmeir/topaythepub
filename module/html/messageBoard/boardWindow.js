const boardTools = require('./boardTools');

exports.buildHtml = function (messageUi,posts) {    
    let html = ``;    
    html +=
        `        
        <div class="closeButton left" id="messageBoardCloseButtonLeft" role="button" aria-label="${messageUi.mBoardCloseText}">✕</div>
        `;

    html +=
        `        
        <div class="closeButton right" id="messageBoardCloseButtonRight">${messageUi.mBoardCloseText}</div>
        `;

    html +=`        
        <div class="mBoardHeader center">
        <span class="mBoardTitle">${messageUi.mBoardHeader}</span>
        ${boardTools.fontControls(messageUi)}
        </div>
        `;

    html += `<div class="posts" id="messageBoardDivPosts"></div>`;

    html +=
        `
        <div class="boardComposer">
        <div class="boardAttach" id="boardAttach" hidden data-camera="${messageUi.boardUploadCamera}"
            data-gallery="${messageUi.boardUploadGallery}" data-paste="${messageUi.boardUploadPaste}"
            data-cancel="${messageUi.boardUploadCancel}">
            <img class="postImgPreview" id="postImgPreview" alt="">
            <span class="boardAttachSize" dir="ltr"></span>
            <button type="button" id="imageRotateButton" aria-label="${messageUi.boardUploadRotate}">↻</button>
            <input type="button" value="${messageUi.boardButtonRemovePicture}" id="imageRemoveButton">
        </div>

        <div class="postInputDiv" id="postInputDiv">
            <textarea id="postInput" class="postInput" name="postInput" rows="1" dir="rtl" aria-label="${messageUi.mBoardPlaceHolder}" placeholder="${messageUi.mBoardPlaceHolder}"></textarea>
            ${boardTools.presence(messageUi)}
        </div>
        
        <div id="progBarDiv" class="progressBarDiv">
            <div id="progBar" class="progressBar"></div>
        </div>

        <div class="postInputTypes">
            <div class="uploadImg">
                <input id="imageSelector" type="file" name="imgUpload" accept="image/jpeg,image/png,image/webp,image/gif" style="display: none;">
                <input id="imageCamera" type="file" accept="image/jpeg,image/png" capture="environment" style="display: none;">
                <input type="button" class="mboardButton" value="${messageUi.boardButtonAddPicture}" id="imageAddButton" />
            </div>            
            <button type="button" class="mboardButton" id="mboardSend" onclick="postSend()">${messageUi.mBoardButtonSend}</button>
            <div class="mboardButtonError" id="mboardSendError">${messageUi.mBoardButtonSendError}</div>
        </div>
        </div>

        `;

    html += boardTools.uploadStatus(messageUi);
    html +=
        `<div class="messageBoardBottom" id="messageBoardBottom">${messageUi.mBoardFooter}</div>`;    
    html += boardTools.imageViewer(messageUi);
    html += boardTools.actionLabels(messageUi);
    return html;
    };    
