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
        ${messageUi.mBoardHeader}
        </div>
        `;

    html += boardTools.fontControls(messageUi);
    html += `<div class="posts" id="messageBoardDivPosts"></div>`;

    html +=
        `
        <div class="postInputDiv" id="postInputDiv">
            <textarea id="postInput" class="postInput" name="postInput" rows="1" dir="rtl" aria-label="${messageUi.mBoardPlaceHolder}" placeholder="${messageUi.mBoardPlaceHolder}"></textarea>
            ${boardTools.presence(messageUi)}
            <img class="postImgPreview" id="postImgPreview" alt="">
        </div>
        
        <div id="progBarDiv" class="progressBarDiv">
            <div id="progBar" class="progressBar"></div>
        </div>

        <div class="postInputTypes">
            <div class="uploadImg">
                <input id="imageSelector" type="file" name="imgUpload" accept="image/jpeg,image/png,image/webp,image/gif" style="display: none;">
                <input type="button" class="mboardButton" value="${messageUi.boardButtonAddPicture}"
                    onclick="document.getElementById('imageSelector').click();" id="imageAddButton" style="display: block;" />
                <input type="button" class="mboardButton" value="${messageUi.boardButtonRemovePicture}" id="imageRemoveButton" style="display: none;" />
            </div>            
            <button type="button" class="mboardButton" id="mboardSend" onclick="postSend()">${messageUi.mBoardButtonSend}</button>
            <div class="mboardButtonError" id="mboardSendError">${messageUi.mBoardButtonSendError}</div>
        </div>

        `;

    html += boardTools.uploadStatus(messageUi);
    html +=
        `<div class="messageBoardBottom" id="messageBoardBottom">${messageUi.mBoardFooter}</div>`;    
    html += boardTools.imageViewer(messageUi);
    return html;
    };    
