-- Runs in an isolated Open Cloud task on the latest saved version of the UGC place.
local function prepare(root, cfg)
    local template = root:FindFirstChild("template")
    local old = root:FindFirstChild("old")
    assert(old and old:IsA("Folder"),"OLD_MISSING")
    assert(template and template:IsA("Accessory"), "TEMPLATE_MISSING")
    local handle = template:FindFirstChild("Handle")
    local camera = template:FindFirstChild("ThumbnailConfiguration")
    assert(handle and handle:IsA("BasePart") and handle:FindFirstChild("FaceCenterAttachment") and handle.FaceCenterAttachment:IsA("Attachment"),"HANDLE_MISSING")
    assert(handle:FindFirstChild("Mesh") and handle.Mesh:IsA("SpecialMesh"),"MESH_MISSING")
    assert(handle.Mesh.MeshId:match("%d+") == cfg.expectedMesh, "TEMPLATE_CHANGED")
    assert(camera and camera:FindFirstChild("ThumbnailCameraValue") and camera:FindFirstChild("ThumbnailCameraTarget"),"CAMERA_MISSING")
    assert(camera.ThumbnailCameraValue:IsA("CFrameValue") and camera.ThumbnailCameraTarget:IsA("ObjectValue")
        and camera.ThumbnailCameraTarget.Value==handle,"CAMERA_MISSING")
    local function verifyCopy(v)
        local h=v:FindFirstChild("Handle")
        local m=h and h:FindFirstChild("Mesh")
        return v.Name==cfg.name and v:GetAttribute("RayroGroup")==cfg.group
            and m and m:IsA("SpecialMesh")
            and m.TextureId:match("%d+")==cfg.image
            and m.MeshId:match("%d+")== (cfg.mesh or cfg.expectedMesh)
    end
    local match = nil
    local last = nil
    for _,v in root:GetChildren() do
        if v:IsA("Accessory") and v:GetAttribute("RayroId")==cfg.id then
            assert(not match,"DUPLICATE")
            match=v
        end
    end
    for _,v in old:GetChildren() do
        if v:IsA("Accessory") and v:FindFirstChild("Handle") then
            if v:GetAttribute("RayroId")==cfg.id then
                if cfg.archive then
                    assert(verifyCopy(v) and v:GetAttribute("RayroAssetId")==cfg.marketId and not match, "COPY_CONFLICT")
                    return {done=true,unchanged=true,z=v.Handle.Position.Z}
                end
                error("ALREADY_ARCHIVED")
            end
            local pt = v.Handle.Position
            if not last or pt.Z > last.Z + 0.01 or (math.abs(pt.Z-last.Z)<0.01 and pt.Y<last.Y) then last=pt end
        end
    end
    if cfg.archive then
        assert(match and verifyCopy(match),"COPY_MISSING")
        local dest = (last or handle.Position) + Vector3.new(0,0,3)
        match.Handle.CFrame = CFrame.new(dest) * match.Handle.CFrame.Rotation
        match:SetAttribute("RayroAssetId",cfg.marketId)
        match.Parent=old
        return {done=true,z=dest.Z}
    end
    if match then
        assert(verifyCopy(match),"COPY_CONFLICT")
        return {done=true,unchanged=true}
    end
    local copy = template:Clone()
    copy.Name=cfg.name
    copy.AccessoryType=Enum.AccessoryType.Face
    copy.Handle.Mesh.TextureId="rbxassetid://"..cfg.image
    if cfg.mesh then copy.Handle.Mesh.MeshId="rbxassetid://"..cfg.mesh end
    copy.ThumbnailConfiguration.ThumbnailCameraTarget.Value=copy.Handle
    copy:SetAttribute("RayroId",cfg.id)
    copy:SetAttribute("RayroGroup",cfg.group)
    -- Separate pending copies from the template and from each other.
    local slot=1
    while slot<1000 do
        local dest=handle.Position+Vector3.new(0,0,3*slot)
        local taken=false
        for _,v in root:GetChildren() do
            if v:IsA("Accessory") and v:FindFirstChild("Handle") and (v.Handle.Position-dest).Magnitude<1.5 then taken=true break end
        end
        if not taken then
            copy.Handle.CFrame=handle.CFrame+Vector3.new(0,0,3*slot)
            copy.Parent=root
            return {done=true,z=dest.Z}
        end
        slot+=1
    end
    error("NO_SPACE")
end
