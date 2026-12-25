    -- Only open the floating panel in our own disposable local workspace.
    if not workspace:WaitForChild("RayroLocalAtelier", 10) then return end
    if game.PlaceId ~= 0 or game:GetService("RunService"):IsRunning() then return end
    local info = DockWidgetPluginGuiInfo.new(Enum.InitialDockState.Float, true, true, 392, 510, 334, 500)
    widget = plugin:CreateDockWidgetPluginGuiAsync("RayroMaskQueue", info)
    widget.Title = "Rayro · UGC workshop"
    local white = Color3.fromRGB(255,255,255)
    local background = Color3.fromRGB(25,25,34)
    local ink = Color3.fromRGB(248,247,252)
    local muted = Color3.fromRGB(180,178,202)
    local accent = Color3.fromRGB(109,80,224)
    local pale = Color3.fromRGB(48,45,69)
    local function new(class, parent, props)
        local item = Instance.new(class)
        for k, v in props do item[k] = v end
        item.Parent = parent
        return item
    end
    local function rounded(target, radius)
        new("UICorner",target,{CornerRadius=UDim.new(0,radius)})
    end
    local root = new("Frame",widget,{BackgroundColor3=background, BorderSizePixel=0, Size=UDim2.fromScale(1,1)})
    local function text(id,body,top,height,points,color,bold)
        return new("TextLabel",root,{
            Name=id, BackgroundTransparency=1, Position=UDim2.fromOffset(14,top),
            Size=UDim2.new(1,-28,0,height), TextColor3=color, TextSize=points, Text=body,
            Font=bold and Enum.Font.GothamBold or Enum.Font.Gotham,
            RichText=false, TextWrapped=true, TextTruncate=Enum.TextTruncate.AtEnd
        })
    end
    text("Group","japannn   /   Face Accessory",14,24,17,ink,true)
    local choices = new("Frame",root,{
        BackgroundTransparency=1, Position=UDim2.fromOffset(16,49),Size=UDim2.new(1,-32,0,45)
    })
    local buttons = {}
    local shownNumber, shownMask, rendered
    for index in rows do
        local btn = new("TextButton",choices,{
            Name="Pick"..index, BackgroundColor3=pale, TextColor3=ink, Font=Enum.Font.GothamBold,
            Text=#rows == 1 and "Select mask" or tostring(index), TextSize=18,
            Position=UDim2.new((index-1)/#rows, 3, 0, 0), Size=UDim2.new(1/#rows,-6,1,0),
            AutoButtonColor=true, BorderSizePixel=0
        })
        rounded(btn,10)
        btn.MouseButton1Click:Connect(function()
            following = false
            if choose(index) and prepared and #rows > 1 then
                local number, mask = which()
                if number == index then submit(number,mask) end
            end
        end)
        buttons[index]=btn
    end
    local viewport = new("ViewportFrame",root,{
        Name="Preview",Position=UDim2.new(.5,-90,0,109),Size=UDim2.fromOffset(180,180),
        BackgroundColor3=Color3.fromRGB(36,35,47), BorderSizePixel=0,
        Ambient=Color3.fromRGB(198,199,211),LightColor=Color3.fromRGB(246,242,242),
        LightDirection=Vector3.new(-.36,-.87,-.65)
    })
    rounded(viewport,18)
    local camera = new("Camera",viewport,{FieldOfView=3.99})
    viewport.CurrentCamera=camera
    local name = text("Name","",297,50,19,ink,true)
    local detail = text("Detail","",347,25,14,muted,false)
    local note = text("Notice","",433,58,14,muted,false)
    local action
    if prepared then
        action = new("TextButton",root,{
            Name="OpenDialog", Position=UDim2.fromOffset(16,379), Size=UDim2.new(1,-32,0,50),
            Font=Enum.Font.GothamBold, TextSize=17,TextColor3=white,Text="",
            BorderSizePixel=0,BackgroundColor3=accent
        })
        rounded(action,12)
        action.MouseButton1Click:Connect(function()
            following=false
            if shownNumber and shownMask then submit(shownNumber,shownMask)
            else choose(1) end
        end)
    else
        text("Sample","Template preview",379,50,17,ink,true)
    end
    local function preview(mask)
        if rendered then rendered:Destroy() rendered=nil end
        if not mask then return end
        local part = mask.Handle:Clone()
        part.Anchored=true
        part.CFrame=CFrame.identity
        local view=mask.ThumbnailConfiguration.ThumbnailCameraValue.Value
        camera.CFrame=CFrame.lookAt(view.Position, Vector3.zero, view.UpVector)
        part.Parent=viewport
        rendered=part
    end
    refresh=function(message)
        local number, mask=which()
        local dirty=mask~=shownMask
        shownNumber, shownMask=number,mask
        for index,btn in buttons do
            btn.BackgroundColor3=number==index and accent or pale
            btn.TextColor3=number==index and white or ink
        end
        widget.Title=number and ("Rayro · Mask "..number.." / "..#rows) or "Rayro · UGC workshop"
        name.Text=mask and mask.Name or "Choose a mask"
        detail.Text=number and ("#"..number.."   ·   Texture "..rows[number].image) or "Select a mask above."
        note.Text=message or (prepared and "Check the group, preview and fees in the Roblox dialog before you submit." or "Preview only. Upload disabled.")
        if action then
            action.Text=number and ("Open upload for mask "..number) or "Select first mask"
        end
        if dirty then pcall(preview,mask) end
    end
    -- Open one verified file at a time. Never submit the Roblox dialog.
    -- The optional hint contains only one bit per mask. It has no authority
    -- to choose a model, publish, spend, or mark a listing as verified.
    local url = "%%PROGRESS_URL%%"
    local function follow(number, mask)
        if url == "" or #rows < 2 or not prepared then return end
        following = true
        local http = game:GetService("HttpService")
        for _=1,144 do
            task.wait(10)
            if not following or not privateWorkspace() or not widget.Enabled or lastNumber ~= number then return end
            local ok, response = pcall(function()
                return http:RequestAsync({
                    Url=url, Method="GET", Headers={["X-Rayro-Progress"]="%%PROGRESS_TOKEN%%"}
                })
            end)
            if not ok or not response.Success or not following then return end
            local flags = response.Body
            if #flags ~= #rows or flags:find("[^01]") then return end
            if flags:sub(number,number) == "1" then
                local current,picked = which()
                if current ~= number or picked ~= mask or not widget.Enabled or not privateWorkspace()
                    or sending or choosing or lastNumber ~= number then return end
                local nextNumber = number+1
                while nextNumber<=#rows and flags:sub(nextNumber,nextNumber) == "1" do nextNumber+=1 end
                if nextNumber>#rows then
                    refresh("Matching listings found. Rayro will verify the files after moderation.")
                    return
                end
                if not choose(nextNumber) or not following then return end
                number,mask = which()
                if number~=nextNumber or not submit(number,mask) then return end
            end
        end
    end
    local opened = false
    local function openFirst()
        if opened or not prepared or lastNumber ~= 0 or choosing then return end
        local number, mask = which()
        if number ~= 1 then return end
        opened = true
        task.delay(0.45, function()
            if lastNumber ~= 0 or not widget or not widget.Enabled or not privateWorkspace() then return end
            local current, picked = which()
            if current == number and picked == mask and submit(number,mask) then follow(number,mask) end
        end)
    end
    selected.SelectionChanged:Connect(function() refresh() openFirst() end)
    local show = toolbar:CreateButton("RayroPanel", "Show selection", "", "Panel")
    show.Click:Connect(function()
        widget.Enabled=true
        refresh()
    end)
    refresh()
    openFirst()
